import { Prisma } from "@prisma/client";

import { APP_DATA_VERSION } from "@/lib/constants";
import prisma, { withDbRetry } from "@/lib/prisma-client";
import type { SyncMetadata } from "@/lib/sync-types";
import { DEFAULT_THEME, normalizeThemePreference } from "@/lib/theme";
import type {
  AppData,
  AppNotification,
  AttendanceRecord,
  AttendanceStatus,
  Timetable,
  TimetableAssignments,
} from "@/types";

export function noonUtcFromDateKey(dateKey: string): Date {
  return new Date(`${dateKey}T12:00:00.000Z`);
}

function normalizeStatus(status: string | null): AttendanceStatus | null {
  if (status === "present" || status === "absent" || status === "no-class") {
    return status;
  }
  return null;
}

export function serializeTimetable(
  cells: Array<{
    day: string;
    period: number;
    subjectId: string | null;
    draftSubjectId: string | null;
  }>,
  timetableSavedAt: Date | null
): Timetable {
  const assignments: TimetableAssignments = {};
  const savedAssignments: TimetableAssignments = {};
  let hasAnySavedCell = false;

  for (const cell of cells) {
    const key = `${cell.day}-P${cell.period}`;
    if (cell.draftSubjectId) {
      assignments[key] = cell.draftSubjectId;
    }
    if (cell.subjectId) {
      savedAssignments[key] = cell.subjectId;
      hasAnySavedCell = true;
    }
  }

  return {
    assignments,
    saved: timetableSavedAt || hasAnySavedCell ? savedAssignments : null,
    savedAt: timetableSavedAt ? timetableSavedAt.toISOString() : null,
  };
}

export function serializeAttendanceRecord(record: {
  id: string;
  dateKey: string;
  updatedAt: Date;
  periods: Array<{
    id: string;
    position: number;
    subjectId: string | null;
    subjectName: string;
    status: string | null;
  }>;
}): AttendanceRecord {
  return {
    id: record.id,
    date: record.dateKey,
    updatedAt: record.updatedAt.toISOString(),
    periods: [...record.periods]
      .sort((a, b) => a.position - b.position)
      .map((period) => ({
        id: period.id,
        position: period.position,
        subjectId: period.subjectId ?? "",
        subjectName: period.subjectName,
        status: normalizeStatus(period.status),
      })),
  };
}

export function serializeNotification(notification: {
  id: string;
  title: string;
  message: string;
  kind: string;
  createdAt: Date;
  read: boolean;
  dateKey: string | null;
}): AppNotification {
  return {
    id: notification.id,
    title: notification.title,
    message: notification.message,
    kind: notification.kind === "reminder" ? "reminder" : "info",
    createdAt: notification.createdAt.toISOString(),
    read: notification.read,
    ...(notification.dateKey ? { dateKey: notification.dateKey } : {}),
  };
}

export function collectPeriodVersions(
  periods: Array<{ id: string; updatedAt: Date }>
): Record<string, string> {
  const versions: Record<string, string> = {};
  for (const period of periods) {
    versions[period.id] = period.updatedAt.toISOString();
  }
  return versions;
}

export async function bumpStudentSyncState(
  tx: Prisma.TransactionClient,
  studentId: string,
  options?: { bumpProfile?: boolean; bumpTimetable?: boolean }
) {
  return tx.student.update({
    where: { id: studentId },
    data: {
      syncVersion: { increment: 1 },
      ...(options?.bumpProfile ? { profileVersion: { increment: 1 } } : {}),
      ...(options?.bumpTimetable ? { timetableVersion: { increment: 1 } } : {}),
    },
    select: {
      syncVersion: true,
      profileVersion: true,
      timetableVersion: true,
    },
  });
}

/**
 * Postgres -> canonical ISO-8601 (UTC, "Z" suffix) so version strings stay
 * byte-identical to `Date.prototype.toISOString()`.
 */
export const ISO_TIMESTAMP_SQL = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
const ISO_UTC = ISO_TIMESTAMP_SQL;

interface RawSubjectRow {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

interface RawCellRow {
  day: string;
  period: number;
  subjectId: string | null;
  draftSubjectId: string | null;
}

interface RawPeriodRow {
  id: string;
  position: number;
  subjectId: string | null;
  subjectName: string;
  status: string | null;
  updatedAt: string;
}

interface RawRecordRow {
  id: string;
  dateKey: string;
  updatedAt: string;
  periods: RawPeriodRow[];
}

interface RawNotificationRow {
  id: string;
  title: string;
  message: string;
  kind: string;
  createdAt: string;
  read: boolean;
  dateKey: string | null;
}

interface RawAppDataPayload {
  student:
    | {
        id: string;
        name: string;
        department: string;
        createdAt: string;
        syncVersion: number;
        profileVersion: number;
        timetableVersion: number;
        timetableSavedAt: string | null;
      }
    | null;
  subjects: RawSubjectRow[];
  cells: RawCellRow[];
  records: RawRecordRow[];
  notifications: RawNotificationRow[];
  theme: string | null;
}

/**
 * Loads the full app snapshot in a single statement.
 *
 * The previous implementation used a Prisma nested `include`, which Prisma
 * expands into one round trip per relation (7 statements). At ~0.5-1s of
 * round-trip latency per statement to the Neon host, that dominated page load.
 * One statement is also a consistent snapshot across all relations.
 */
export async function loadStudentAppDataWithSync(
  studentId: string
): Promise<{ data: AppData; sync: SyncMetadata } | null> {
  const rows = await withDbRetry(() => loadStudentAppDataRows(studentId));
  return parseAppDataRows(rows);
}

async function loadStudentAppDataRows(studentId: string) {
  return prisma.$queryRaw<Array<{ payload: string }>>(Prisma.sql`
    SELECT json_build_object(
      'student', (
        SELECT json_build_object(
          'id', s."id",
          'name', s."name",
          'department', s."department",
          'createdAt', to_char(s."createdAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_UTC)}),
          'syncVersion', s."syncVersion",
          'profileVersion', s."profileVersion",
          'timetableVersion', s."timetableVersion",
          'timetableSavedAt', CASE
            WHEN s."timetableSavedAt" IS NULL THEN NULL
            ELSE to_char(s."timetableSavedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_UTC)})
          END
        )
        FROM "Student" s
        WHERE s."id" = ${studentId}
      ),
      'subjects', (
        SELECT COALESCE(json_agg(json_build_object(
          'id', x."id",
          'name', x."name",
          'createdAt', to_char(x."createdAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_UTC)}),
          'updatedAt', to_char(x."updatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_UTC)})
        ) ORDER BY x."createdAt" ASC), '[]'::json)
        FROM "Subject" x
        WHERE x."studentId" = ${studentId}
      ),
      'cells', (
        SELECT COALESCE(json_agg(json_build_object(
          'day', c."day",
          'period', c."period",
          'subjectId', c."subjectId",
          'draftSubjectId', c."draftSubjectId"
        ) ORDER BY c."day" ASC, c."period" ASC), '[]'::json)
        FROM "TimetableCell" c
        WHERE c."studentId" = ${studentId}
      ),
      'records', (
        SELECT COALESCE(json_agg(json_build_object(
          'id', r."id",
          'dateKey', r."dateKey",
          'updatedAt', to_char(r."updatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_UTC)}),
          'periods', (
            SELECT COALESCE(json_agg(json_build_object(
              'id', p."id",
              'position', p."position",
              'subjectId', p."subjectId",
              'subjectName', p."subjectName",
              'status', p."status",
              'updatedAt', to_char(p."updatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_UTC)})
            ) ORDER BY p."position" ASC), '[]'::json)
            FROM "PeriodAttendance" p
            WHERE p."recordId" = r."id"
          )
        ) ORDER BY r."dateKey" ASC), '[]'::json)
        FROM "AttendanceRecord" r
        WHERE r."studentId" = ${studentId}
      ),
      'notifications', (
        SELECT COALESCE(json_agg(json_build_object(
          'id', n."id",
          'title', n."title",
          'message', n."message",
          'kind', n."kind",
          'createdAt', to_char(n."createdAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_UTC)}),
          'read', n."read",
          'dateKey', n."dateKey"
        ) ORDER BY n."createdAt" DESC), '[]'::json)
        FROM "Notification" n
        WHERE n."studentId" = ${studentId}
      ),
      'theme', (SELECT p."theme" FROM "UserPreferences" p WHERE p."studentId" = ${studentId})
    )::text AS payload
  `);

}

function parseAppDataRows(rows: Array<{ payload: string }>): {
  data: AppData;
  sync: SyncMetadata;
} | null {
  const raw = rows[0]?.payload;
  if (!raw) return null;

  const parsed = JSON.parse(raw) as RawAppDataPayload;
  if (!parsed.student) return null;

  const student = parsed.student;

  const subjectVersions: Record<string, string> = {};
  for (const subject of parsed.subjects) {
    subjectVersions[subject.id] = subject.updatedAt;
  }

  const periodVersions: Record<string, string> = {};
  for (const record of parsed.records) {
    for (const period of record.periods) {
      periodVersions[period.id] = period.updatedAt;
    }
  }

  const data: AppData = {
    version: APP_DATA_VERSION,
    student: {
      id: student.id,
      name: student.name,
      department: student.department,
      createdAt: student.createdAt,
    },
    subjects: parsed.subjects.map((subject) => ({
      id: subject.id,
      name: subject.name,
      createdAt: subject.createdAt,
    })),
    timetable: serializeTimetable(
      parsed.cells.map((cell) => ({
        day: cell.day,
        period: Number(cell.period),
        subjectId: cell.subjectId,
        draftSubjectId: cell.draftSubjectId,
      })),
      student.timetableSavedAt ? new Date(student.timetableSavedAt) : null
    ),
    attendance: parsed.records.map((record) =>
      serializeAttendanceRecord({
        id: record.id,
        dateKey: record.dateKey,
        updatedAt: new Date(record.updatedAt),
        periods: record.periods.map((period) => ({
          id: period.id,
          position: Number(period.position),
          subjectId: period.subjectId,
          subjectName: period.subjectName,
          status: period.status,
        })),
      })
    ),
    notifications: parsed.notifications.map((notification) =>
      serializeNotification({
        id: notification.id,
        title: notification.title,
        message: notification.message,
        kind: notification.kind,
        createdAt: new Date(notification.createdAt),
        read: notification.read,
        dateKey: notification.dateKey,
      })
    ),
    preferences: {
      theme: normalizeThemePreference(parsed.theme, DEFAULT_THEME),
    },
  };

  return {
    data,
    sync: {
      syncVersion: student.syncVersion,
      profileVersion: student.profileVersion,
      timetableVersion: student.timetableVersion,
      subjectVersions,
      periodVersions,
    },
  };
}

export async function loadStudentAppData(studentId: string): Promise<AppData | null> {
  const loaded = await loadStudentAppDataWithSync(studentId);
  return loaded ? loaded.data : null;
}
