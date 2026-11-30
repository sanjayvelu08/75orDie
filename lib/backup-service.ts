import { Prisma } from "@prisma/client";

import type { AttendanceStatus } from "@/types";
import prisma from "@/lib/prisma-client";
import { APP_VERSION } from "@/lib/constants";
import { loadStudentAppDataWithSync } from "@/lib/app-data-server";
import { createId } from "@/lib/utils";
import type { NormalizedBackup } from "@/lib/validation/backup";

const STATUSES = new Set<AttendanceStatus>(["present", "absent", "no-class"]);

export interface BackupFile {
  kind: "75ordie-backup";
  appVersion: string;
  exportedAt: string;
  data: NonNullable<Awaited<ReturnType<typeof loadStudentAppDataWithSync>>>["data"];
}

export interface RestoreCounts {
  subjects: number;
  timetableCells: number;
  attendanceDays: number;
  periods: number;
  notifications: number;
  profileUpdated: boolean;
}

function parseTimestamp(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function parseCellKey(key: string): { day: string; period: number } | null {
  const match = /^(Mon|Tue|Wed|Thu|Fri)-P([1-8])$/.exec(key);
  if (!match) return null;
  return { day: match[1], period: Number(match[2]) };
}

/** Builds the downloadable backup payload for one authenticated student. */
export async function exportStudentBackup(studentId: string): Promise<BackupFile | null> {
  const snapshot = await loadStudentAppDataWithSync(studentId);
  if (!snapshot) return null;

  return {
    kind: "75ordie-backup",
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    data: snapshot.data,
  };
}

/**
 * Deletes every app record owned by the student in one statement.
 *
 * The `Student` row, the Better Auth `user`, its `Account` (password) and
 * session rows are untouched, so the account can still sign in afterwards.
 * A single statement keeps the reset atomic on a high-latency connection:
 * either every count returns or nothing is deleted.
 */
export async function resetStudentData(studentId: string) {
  const rows = await prisma.$queryRaw<
    Array<{
      attendanceDays: number;
      timetableCells: number;
      subjects: number;
      notifications: number;
      migrations: number;
      syncVersion: number;
      profileVersion: number;
      timetableVersion: number;
    }>
  >(Prisma.sql`
    WITH
      del_records AS (
        DELETE FROM "AttendanceRecord" WHERE "studentId" = ${studentId} RETURNING "id"
      ),
      del_cells AS (
        DELETE FROM "TimetableCell" WHERE "studentId" = ${studentId} RETURNING "id"
      ),
      del_subjects AS (
        DELETE FROM "Subject" WHERE "studentId" = ${studentId} RETURNING "id"
      ),
      del_notifications AS (
        DELETE FROM "Notification" WHERE "studentId" = ${studentId} RETURNING "id"
      ),
      del_migrations AS (
        DELETE FROM "LocalMigration" WHERE "studentId" = ${studentId} RETURNING "id"
      ),
      updated_student AS (
        UPDATE "Student"
        SET "name" = '', "department" = '', "timetableSavedAt" = NULL,
            "syncVersion" = "syncVersion" + 1,
            "profileVersion" = "profileVersion" + 1,
            "timetableVersion" = "timetableVersion" + 1,
            "updatedAt" = now()
        WHERE "id" = ${studentId}
        RETURNING "syncVersion", "profileVersion", "timetableVersion"
      )
    SELECT
      (SELECT count(*) FROM del_records)::int AS "attendanceDays",
      (SELECT count(*) FROM del_cells)::int AS "timetableCells",
      (SELECT count(*) FROM del_subjects)::int AS "subjects",
      (SELECT count(*) FROM del_notifications)::int AS "notifications",
      (SELECT count(*) FROM del_migrations)::int AS "migrations",
      s."syncVersion" AS "syncVersion",
      s."profileVersion" AS "profileVersion",
      s."timetableVersion" AS "timetableVersion"
    FROM updated_student s
  `);

  const row = rows[0] ?? {
    attendanceDays: 0,
    timetableCells: 0,
    subjects: 0,
    notifications: 0,
    migrations: 0,
    syncVersion: 0,
    profileVersion: 0,
    timetableVersion: 0,
  };

  return {
    deleted: {
      attendanceDays: row.attendanceDays,
      timetableCells: row.timetableCells,
      subjects: row.subjects,
      notifications: row.notifications,
      migrations: row.migrations,
    },
    sync: {
      syncVersion: row.syncVersion,
      profileVersion: row.profileVersion,
      timetableVersion: row.timetableVersion,
    },
  };
}

/**
 * Replaces the student's app data with a normalized backup.
 *
 * Every row is written with a freshly generated id and all subject references
 * are remapped, so an imported file can never collide with rows owned by
 * another account (ids are global) and duplicate ids inside the file are safe.
 * The replace is a single SQL statement with CTEs: it is atomic, so a failed or
 * interrupted request leaves the previous data intact.
 */
export async function importStudentBackup(
  studentId: string,
  backup: NormalizedBackup
): Promise<{
  restored: RestoreCounts;
  sync: { syncVersion: number; profileVersion: number; timetableVersion: number };
}> {
  const subjectRows = backup.subjects.map((subject) => ({
    id: createId("sub"),
    name: subject.name,
  }));

  const idMap = new Map<string, string>();
  backup.subjects.forEach((subject, index) => {
    if (subject.sourceId) idMap.set(subject.sourceId, subjectRows[index].id);
  });

  const cellKeys = new Set([
    ...Object.keys(backup.assignments),
    ...Object.keys(backup.saved ?? {}),
  ]);
  const cellRows: Array<{
    id: string;
    day: string;
    period: number;
    subjectId: string | null;
    draftSubjectId: string | null;
  }> = [];
  for (const key of cellKeys) {
    const parsed = parseCellKey(key);
    if (!parsed) continue;
    const savedSubjectId = backup.saved?.[key] ? idMap.get(backup.saved[key]) ?? null : null;
    const draftSubjectId = backup.assignments[key]
      ? idMap.get(backup.assignments[key]) ?? null
      : null;
    if (!savedSubjectId && !draftSubjectId) continue;
    cellRows.push({
      id: createId("cell"),
      day: parsed.day,
      period: parsed.period,
      subjectId: savedSubjectId,
      draftSubjectId,
    });
  }

  const recordRows: Array<{ id: string; dateKey: string }> = [];
  const periodRows: Array<{
    id: string;
    recordId: string;
    subjectId: string | null;
    subjectName: string;
    position: number;
    status: AttendanceStatus | null;
  }> = [];
  for (const record of backup.attendance) {
    const recordId = createId("rec");
    recordRows.push({ id: recordId, dateKey: record.date });
    record.periods.forEach((period, index) => {
      periodRows.push({
        id: createId("per"),
        recordId,
        subjectId: period.sourceSubjectId ? idMap.get(period.sourceSubjectId) ?? null : null,
        subjectName: period.subjectName,
        position: index + 1,
        status: period.status && STATUSES.has(period.status) ? period.status : null,
      });
    });
  }

  const notificationRows = backup.notifications.map((notification) => ({
    id: createId("notif"),
    kind: notification.kind,
    title: notification.title,
    message: notification.message,
    read: notification.read,
    dateKey: notification.dateKey,
    createdAt: parseTimestamp(notification.createdAt),
  }));

  const hasSavedGrid = cellRows.some((cell) => cell.subjectId !== null);
  const savedAt = hasSavedGrid ? parseTimestamp(backup.savedAt) ?? new Date().toISOString() : null;
  const preferencesId = createId("pref");

  // Postgres cannot delete and re-insert rows of the same table in one
  // statement (unique checks do not see the CTE's delete), so the replace is
  // two statements inside one transaction: clear, then write.
  const [, insertResult] = await prisma.$transaction([
    prisma.$queryRaw(Prisma.sql`
      WITH
        del_records AS (
          DELETE FROM "AttendanceRecord" WHERE "studentId" = ${studentId} RETURNING "id"
        ),
        del_cells AS (
          DELETE FROM "TimetableCell" WHERE "studentId" = ${studentId} RETURNING "id"
        ),
        del_subjects AS (
          DELETE FROM "Subject" WHERE "studentId" = ${studentId} RETURNING "id"
        ),
        del_notifications AS (
          DELETE FROM "Notification" WHERE "studentId" = ${studentId} RETURNING "id"
        )
      SELECT
        (SELECT count(*) FROM del_records)::int +
        (SELECT count(*) FROM del_cells)::int +
        (SELECT count(*) FROM del_subjects)::int +
        (SELECT count(*) FROM del_notifications)::int AS "deleted"
    `),
    prisma.$queryRaw<
      Array<{
        syncVersion: number;
        profileVersion: number;
        timetableVersion: number;
      }>
    >(Prisma.sql`
    WITH
      new_subjects AS (
        INSERT INTO "Subject" ("id", "studentId", "name", "createdAt", "updatedAt")
        SELECT x->>'id', ${studentId}, x->>'name', now(), now()
        FROM json_array_elements(${JSON.stringify(subjectRows)}::json) AS x
        RETURNING "id"
      ),
      new_cells AS (
        INSERT INTO "TimetableCell"
          ("id", "studentId", "day", "period", "subjectId", "draftSubjectId", "createdAt", "updatedAt")
        SELECT x->>'id', ${studentId}, x->>'day', (x->>'period')::int,
               NULLIF(x->>'subjectId', ''), NULLIF(x->>'draftSubjectId', ''), now(), now()
        FROM json_array_elements(${JSON.stringify(cellRows)}::json) AS x
        WHERE (SELECT count(*) FROM new_subjects) >= 0
        RETURNING "id"
      ),
      new_records AS (
        INSERT INTO "AttendanceRecord"
          ("id", "studentId", "date", "dateKey", "createdAt", "updatedAt")
        SELECT x->>'id', ${studentId},
               ((x->>'dateKey') || 'T12:00:00.000Z')::timestamptz, x->>'dateKey', now(), now()
        FROM json_array_elements(${JSON.stringify(recordRows)}::json) AS x
        RETURNING "id"
      ),
      new_periods AS (
        INSERT INTO "PeriodAttendance"
          ("id", "recordId", "subjectId", "subjectName", "position", "status", "createdAt", "updatedAt")
        SELECT x->>'id', x->>'recordId', NULLIF(x->>'subjectId', ''), x->>'subjectName',
               (x->>'position')::int, NULLIF(x->>'status', ''), now(), now()
        FROM json_array_elements(${JSON.stringify(periodRows)}::json) AS x
        WHERE (SELECT count(*) FROM new_records) >= 0
        AND (SELECT count(*) FROM new_subjects) >= 0
        RETURNING "id"
      ),
      new_notifications AS (
        INSERT INTO "Notification"
          ("id", "studentId", "kind", "title", "message", "read", "dateKey", "createdAt", "updatedAt")
        SELECT x->>'id', ${studentId}, x->>'kind', x->>'title', x->>'message',
               (x->>'read')::boolean, NULLIF(x->>'dateKey', ''),
               COALESCE((x->>'createdAt')::timestamptz, now()), now()
        FROM json_array_elements(${JSON.stringify(notificationRows)}::json) AS x
        RETURNING "id"
      ),
      updated_preferences AS (
        INSERT INTO "UserPreferences" ("id", "studentId", "theme", "themeCustomized", "createdAt", "updatedAt")
        SELECT ${preferencesId}, ${studentId}, ${backup.theme}, true, now(), now()
        WHERE ${backup.theme}::text IS NOT NULL
        ON CONFLICT ("studentId") DO UPDATE
          SET "theme" = EXCLUDED."theme", "themeCustomized" = true, "updatedAt" = now()
        RETURNING "id"
      ),
      updated_student AS (
        UPDATE "Student"
        SET "name" = ${backup.student?.name ?? ""},
            "department" = ${backup.student?.department ?? ""},
            "timetableSavedAt" = ${savedAt}::timestamptz,
            "syncVersion" = "syncVersion" + 1,
            "profileVersion" = "profileVersion" + 1,
            "timetableVersion" = "timetableVersion" + 1,
            "updatedAt" = now()
        WHERE "id" = ${studentId}
          AND (SELECT count(*) FROM new_cells) >= 0
          AND (SELECT count(*) FROM new_periods) >= 0
          AND (SELECT count(*) FROM new_notifications) >= 0
        RETURNING "syncVersion", "profileVersion", "timetableVersion"
      )
    SELECT s."syncVersion", s."profileVersion", s."timetableVersion"
    FROM updated_student s
  `),
  ]);

  const rows = insertResult as Array<{
    syncVersion: number;
    profileVersion: number;
    timetableVersion: number;
  }>;

  const sync = rows[0] ?? {
    syncVersion: 0,
    profileVersion: 0,
    timetableVersion: 0,
  };

  return {
    restored: {
      subjects: subjectRows.length,
      timetableCells: cellRows.length,
      attendanceDays: recordRows.length,
      periods: periodRows.length,
      notifications: notificationRows.length,
      profileUpdated: Boolean(backup.student),
    },
    sync,
  };
}
