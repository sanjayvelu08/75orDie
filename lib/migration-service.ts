import crypto from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";

import prisma from "@/lib/prisma-client";
import { DEFAULT_THEME, normalizeThemePreference } from "@/lib/theme";
import {
  hasMeaningfulLocalData,
  parseTimetableCellKey,
  summarizeLocalPayload,
  type LocalDataSummary,
  type NormalizedLocalPayload,
} from "@/lib/validation/migration";

export type ConflictStrategy = "keep-cloud" | "prefer-local";

export interface MigrationConflict {
  area: "profile" | "timetable" | "attendance" | "preferences";
  message: string;
  dates?: string[];
}

export interface CloudDataSummary {
  hasProfile: boolean;
  studentName: string;
  studentDepartment: string;
  subjectsCount: number;
  timetableCellsCount: number;
  attendanceDaysCount: number;
  periodsCount: number;
  notificationsCount: number;
  theme: string;
}

export interface MigrationCounts {
  profileUpdated: boolean;
  subjectsCreated: number;
  subjectsReused: number;
  timetableCellsUpserted: number;
  attendanceDaysCreated: number;
  attendanceDaysUpdated: number;
  periodsCreated: number;
  notificationsCreated: number;
  preferencesUpdated: boolean;
}

export interface MigrationPreviewResult {
  alreadyMigrated: boolean;
  hasLocalData: boolean;
  sourceHash: string;
  localSummary: LocalDataSummary;
  cloudSummary: CloudDataSummary;
  conflicts: MigrationConflict[];
}

export type MigrationExecuteResult =
  | {
      status: "already-migrated" | "empty";
      alreadyMigrated: boolean;
      sourceHash: string;
      migrated: MigrationCounts;
      conflicts: MigrationConflict[];
    }
  | {
      status: "conflict";
      alreadyMigrated: false;
      sourceHash: string;
      localSummary: LocalDataSummary;
      cloudSummary: CloudDataSummary;
      conflicts: MigrationConflict[];
    }
  | {
      status: "migrated";
      alreadyMigrated: false;
      sourceHash: string;
      migrated: MigrationCounts;
      conflicts: MigrationConflict[];
    };

export function zeroMigrationCounts(): MigrationCounts {
  return {
    profileUpdated: false,
    subjectsCreated: 0,
    subjectsReused: 0,
    timetableCellsUpserted: 0,
    attendanceDaysCreated: 0,
    attendanceDaysUpdated: 0,
    periodsCreated: 0,
    notificationsCreated: 0,
    preferencesUpdated: false,
  };
}

function stableSortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stableSortValue);
  }
  if (value && typeof value === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[key] = stableSortValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export function computeLocalSourceHash(normalized: NormalizedLocalPayload): string {
  const canonical = JSON.stringify(stableSortValue(normalized));
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

function noonUtcFromDateKey(dateKey: string): Date {
  return new Date(`${dateKey}T12:00:00.000Z`);
}

type DbReader = Prisma.TransactionClient | PrismaClient;

async function inspectCloudAndConflicts(
  db: DbReader,
  studentId: string,
  normalized: NormalizedLocalPayload
) {
  const student = await db.student.findUnique({
    where: { id: studentId },
    include: {
      preferences: true,
      subjects: { orderBy: { createdAt: "asc" } },
      timetableCells: { include: { subject: true, draftSubject: true } },
      records: { include: { periods: { orderBy: { position: "asc" } } } },
      notifications: true,
    },
  });

  if (!student) {
    throw new Error("Authenticated student profile could not be resolved.");
  }

  const subjects = student.subjects;
  const timetableCells = student.timetableCells;
  const attendanceRecords = student.records;
  const notifications = student.notifications;

  const cloudTheme = normalizeThemePreference(student.preferences?.theme, DEFAULT_THEME);
  const periodsCount = attendanceRecords.reduce((sum, r) => sum + r.periods.length, 0);

  const cloudSummary: CloudDataSummary = {
    hasProfile: Boolean(student.name.trim() || student.department.trim()),
    studentName: student.name.trim(),
    studentDepartment: student.department.trim(),
    subjectsCount: subjects.length,
    timetableCellsCount: timetableCells.length,
    attendanceDaysCount: attendanceRecords.length,
    periodsCount,
    notificationsCount: notifications.length,
    theme: cloudTheme,
  };

  const conflicts: MigrationConflict[] = [];
  const localSubjectNameById = new Map(normalized.subjects.map((s) => [s.id, s.name]));

  // 1. Profile conflict
  if (
    normalized.student &&
    (normalized.student.name || normalized.student.department) &&
    (student.name.trim() || student.department.trim()) &&
    (student.name.trim() !== normalized.student.name ||
      student.department.trim() !== normalized.student.department)
  ) {
    conflicts.push({
      area: "profile",
      message: `Cloud profile (${student.name.trim() || "empty"} / ${student.department.trim() || "empty"}) differs from local profile (${normalized.student.name || "empty"} / ${normalized.student.department || "empty"}).`,
    });
  }

  // 2. Timetable conflict (overlapping cell assigned to a different subject)
  const cloudCellByKey = new Map<string, { saved: string | null; draft: string | null }>();
  for (const cell of timetableCells) {
    cloudCellByKey.set(`${cell.day}-P${cell.period}`, {
      saved: cell.subject?.name.toLowerCase() ?? null,
      draft: cell.draftSubject?.name.toLowerCase() ?? null,
    });
  }

  let timetableOverlapConflicts = 0;
  const localKeys = new Set([
    ...Object.keys(normalized.timetable.saved ?? {}),
    ...Object.keys(normalized.timetable.assignments),
  ]);
  for (const key of localKeys) {
    const cloudCell = cloudCellByKey.get(key);
    if (!cloudCell) continue;

    const localSavedId = normalized.timetable.saved?.[key] ?? null;
    const localDraftId = normalized.timetable.assignments[key] ?? null;
    const localSavedName = localSavedId ? localSubjectNameById.get(localSavedId)?.toLowerCase() ?? null : null;
    const localDraftName = localDraftId ? localSubjectNameById.get(localDraftId)?.toLowerCase() ?? null : null;

    const savedDiffers = Boolean(cloudCell.saved && localSavedName && cloudCell.saved !== localSavedName);
    const draftDiffers = Boolean(cloudCell.draft && localDraftName && cloudCell.draft !== localDraftName);
    if (savedDiffers || draftDiffers) {
      timetableOverlapConflicts += 1;
    }
  }
  if (timetableOverlapConflicts > 0) {
    conflicts.push({
      area: "timetable",
      message: `${timetableOverlapConflicts} timetable slot${timetableOverlapConflicts === 1 ? "" : "s"} already exist in your cloud timetable with different subjects.`,
    });
  }

  // 3. Attendance conflict (same dateKey with existing periods that differ)
  const cloudRecordByDateKey = new Map(attendanceRecords.map((r) => [r.dateKey, r]));
  const conflictingDates: string[] = [];
  for (const localRec of normalized.attendance) {
    const existing = cloudRecordByDateKey.get(localRec.date);
    if (!existing || existing.periods.length === 0) continue;

    const sameLength = existing.periods.length === localRec.periods.length;
    const sameContent =
      sameLength &&
      existing.periods.every((ep, idx) => {
        const lp = localRec.periods[idx];
        return (
          lp &&
          ep.position === lp.position &&
          ep.subjectName.trim().toLowerCase() === lp.subjectName.trim().toLowerCase() &&
          (ep.status ?? null) === (lp.status ?? null)
        );
      });

    if (!sameContent) {
      conflictingDates.push(localRec.date);
    }
  }
  if (conflictingDates.length > 0) {
    conflicts.push({
      area: "attendance",
      dates: conflictingDates,
      message: `${conflictingDates.length} attendance date${conflictingDates.length === 1 ? "" : "s"} (${conflictingDates.slice(0, 3).join(", ")}${conflictingDates.length > 3 ? ", …" : ""}) already exist in your cloud history with different entries.`,
    });
  }

  // 4. Preferences / theme conflict
  const cloudThemeCustomized =
    Boolean(student.preferences?.themeCustomized) ||
    cloudTheme !== "dark" ||
    subjects.length > 0 ||
    timetableCells.length > 0 ||
    attendanceRecords.length > 0;
  if (cloudThemeCustomized && cloudTheme !== normalized.preferences.theme) {
    conflicts.push({
      area: "preferences",
      message: `Cloud theme (${cloudTheme}) differs from local theme (${normalized.preferences.theme}).`,
    });
  }

  return {
    student,
    subjects,
    timetableCells,
    attendanceRecords,
    notifications,
    cloudSummary,
    conflicts,
    cloudThemeCustomized,
  };
}

export async function previewLocalMigration(
  studentId: string,
  normalized: NormalizedLocalPayload
): Promise<MigrationPreviewResult> {
  const sourceHash = computeLocalSourceHash(normalized);
  const localSummary = summarizeLocalPayload(normalized);
  const hasLocalData = hasMeaningfulLocalData(normalized);

  const [existingMigration, inspection] = await Promise.all([
    prisma.localMigration.findUnique({
      where: {
        studentId_sourceHash: {
          studentId,
          sourceHash,
        },
      },
      select: { id: true },
    }),
    inspectCloudAndConflicts(prisma, studentId, normalized),
  ]);

  return {
    alreadyMigrated: Boolean(existingMigration),
    hasLocalData,
    sourceHash,
    localSummary,
    cloudSummary: inspection.cloudSummary,
    conflicts: inspection.conflicts,
  };
}

export async function executeLocalMigration(params: {
  userId: string;
  studentId: string;
  normalized: NormalizedLocalPayload;
  conflictStrategy?: ConflictStrategy;
  confirmConflicts?: boolean;
}): Promise<MigrationExecuteResult> {
  const { userId, studentId, normalized, conflictStrategy, confirmConflicts } = params;
  const sourceHash = computeLocalSourceHash(normalized);
  const localSummary = summarizeLocalPayload(normalized);

  return prisma.$transaction(
    async (tx) => {
      const existingMigration = await tx.localMigration.findUnique({
        where: {
          studentId_sourceHash: {
            studentId,
            sourceHash,
          },
        },
        select: { id: true },
      });

      if (existingMigration) {
        return {
          status: "already-migrated",
          alreadyMigrated: true,
          sourceHash,
          migrated: zeroMigrationCounts(),
          conflicts: [],
        };
      }

      if (!hasMeaningfulLocalData(normalized)) {
        return {
          status: "empty",
          alreadyMigrated: false,
          sourceHash,
          migrated: zeroMigrationCounts(),
          conflicts: [],
        };
      }

      const {
        student,
        subjects: existingSubjects,
        timetableCells: existingTimetableCells,
        attendanceRecords: existingAttendanceRecords,
        notifications: existingNotifications,
        cloudSummary,
        conflicts,
        cloudThemeCustomized,
      } = await inspectCloudAndConflicts(tx, studentId, normalized);

      if (conflicts.length > 0 && (!confirmConflicts || !conflictStrategy)) {
        return {
          status: "conflict",
          alreadyMigrated: false,
          sourceHash,
          localSummary,
          cloudSummary,
          conflicts,
        };
      }

      const strategy: ConflictStrategy = conflictStrategy ?? "keep-cloud";
      const counts = zeroMigrationCounts();

      // 1. Student profile + timetableSavedAt in a single student update when needed
      let nextStudentName = student.name;
      let nextStudentDept = student.department;
      let studentDirty = false;

      if (normalized.student) {
        const cloudIsEmpty = !student.name.trim() && !student.department.trim();
        if (cloudIsEmpty || strategy === "prefer-local") {
          const candidateName = normalized.student.name || student.name;
          const candidateDept = normalized.student.department || student.department;
          if (candidateName !== student.name || candidateDept !== student.department) {
            nextStudentName = candidateName;
            nextStudentDept = candidateDept;
            studentDirty = true;
            counts.profileUpdated = true;
          }
        }
      }

      let nextSavedAt = student.timetableSavedAt;
      if (
        normalized.timetable.savedAt &&
        (!student.timetableSavedAt || strategy === "prefer-local")
      ) {
        nextSavedAt = new Date(normalized.timetable.savedAt);
        studentDirty = true;
      }

      if (studentDirty) {
        await tx.student.update({
          where: { id: studentId },
          data: {
            name: nextStudentName,
            department: nextStudentDept,
            timetableSavedAt: nextSavedAt,
          },
        });
        if (counts.profileUpdated && nextStudentName) {
          await tx.user.update({
            where: { id: userId },
            data: { name: nextStudentName },
          });
        }
      }

      // 2. Subjects (batch create new subjects in one roundtrip)
      const existingSubjectByLower = new Map(
        existingSubjects.map((s) => [s.name.trim().toLowerCase(), s.id])
      );
      const subjectIdMap = new Map<string, string>();
      const subjectsToCreate: Array<{
        localId: string;
        lower: string;
        name: string;
        createdAt: Date;
      }> = [];

      for (const localSub of normalized.subjects) {
        const lower = localSub.name.toLowerCase();
        const existingId = existingSubjectByLower.get(lower);
        if (existingId) {
          subjectIdMap.set(localSub.id, existingId);
          counts.subjectsReused += 1;
        } else {
          subjectsToCreate.push({
            localId: localSub.id,
            lower,
            name: localSub.name,
            createdAt: localSub.createdAt ? new Date(localSub.createdAt) : new Date(),
          });
        }
      }

      if (subjectsToCreate.length > 0) {
        const createdSubjects = await tx.subject.createManyAndReturn({
          data: subjectsToCreate.map((s) => ({
            studentId,
            name: s.name,
            createdAt: s.createdAt,
          })),
        });
        for (let i = 0; i < createdSubjects.length; i += 1) {
          const created = createdSubjects[i];
          const source = subjectsToCreate[i];
          if (created && source) {
            subjectIdMap.set(source.localId, created.id);
            existingSubjectByLower.set(source.lower, created.id);
            counts.subjectsCreated += 1;
          }
        }
      }

      // 3. Timetable cells (batch create new cells, update conflicting ones only if changed)
      const existingCellByKey = new Map(
        existingTimetableCells.map((c) => [`${c.day}-P${c.period}`, c])
      );
      const allKeys = new Set([
        ...Object.keys(normalized.timetable.saved ?? {}),
        ...Object.keys(normalized.timetable.assignments),
      ]);

      const cellsToCreate: Prisma.TimetableCellCreateManyInput[] = [];
      for (const key of allKeys) {
        const parsedKey = parseTimetableCellKey(key);
        if (!parsedKey) continue;

        const localSavedSid = normalized.timetable.saved?.[key];
        const localDraftSid = normalized.timetable.assignments[key];
        const mappedSavedId = localSavedSid ? (subjectIdMap.get(localSavedSid) ?? null) : null;
        const mappedDraftId = localDraftSid ? (subjectIdMap.get(localDraftSid) ?? null) : null;

        if (!mappedSavedId && !mappedDraftId) continue;

        const existingCell = existingCellByKey.get(key);
        if (!existingCell) {
          cellsToCreate.push({
            studentId,
            day: parsedKey.day,
            period: parsedKey.period,
            subjectId: mappedSavedId,
            draftSubjectId: mappedDraftId,
          });
          counts.timetableCellsUpserted += 1;
        } else if (strategy === "prefer-local") {
          await tx.timetableCell.update({
            where: { id: existingCell.id },
            data: {
              subjectId: mappedSavedId,
              draftSubjectId: mappedDraftId,
            },
          });
          counts.timetableCellsUpserted += 1;
        } else {
          const nextSaved = existingCell.subjectId ?? mappedSavedId;
          const nextDraft = existingCell.draftSubjectId ?? mappedDraftId;
          if (nextSaved !== existingCell.subjectId || nextDraft !== existingCell.draftSubjectId) {
            await tx.timetableCell.update({
              where: { id: existingCell.id },
              data: {
                subjectId: nextSaved,
                draftSubjectId: nextDraft,
              },
            });
            counts.timetableCellsUpserted += 1;
          }
        }
      }

      if (cellsToCreate.length > 0) {
        await tx.timetableCell.createMany({ data: cellsToCreate });
      }

      // 4. Attendance records & ordered periods (batch create new records + periods)
      const existingRecordByDateKey = new Map(existingAttendanceRecords.map((r) => [r.dateKey, r]));
      const newRecordsInput: Array<{
        rec: NormalizedLocalPayload["attendance"][number];
        periods: Array<{
          subjectId: string | null;
          subjectName: string;
          position: number;
          status: string | null;
        }>;
      }> = [];

      for (const localRec of normalized.attendance) {
        if (localRec.periods.length === 0) continue;

        const existingRec = existingRecordByDateKey.get(localRec.date);
        const periodData = localRec.periods.map((p) => ({
          subjectId: p.subjectId ? (subjectIdMap.get(p.subjectId) ?? null) : null,
          subjectName: p.subjectName,
          position: p.position,
          status: p.status,
        }));

        if (!existingRec) {
          newRecordsInput.push({ rec: localRec, periods: periodData });
        } else if (existingRec.periods.length === 0 || strategy === "prefer-local") {
          await tx.periodAttendance.deleteMany({
            where: { recordId: existingRec.id },
          });
          await tx.periodAttendance.createMany({
            data: periodData.map((p) => ({
              recordId: existingRec.id,
              ...p,
            })),
          });
          await tx.attendanceRecord.update({
            where: { id: existingRec.id },
            data: {
              date: noonUtcFromDateKey(localRec.date),
              updatedAt: localRec.updatedAt ? new Date(localRec.updatedAt) : new Date(),
            },
          });
          counts.attendanceDaysUpdated += 1;
          counts.periodsCreated += periodData.length;
        }
      }

      if (newRecordsInput.length > 0) {
        const createdRecords = await tx.attendanceRecord.createManyAndReturn({
          data: newRecordsInput.map(({ rec }) => ({
            studentId,
            dateKey: rec.date,
            date: noonUtcFromDateKey(rec.date),
            updatedAt: rec.updatedAt ? new Date(rec.updatedAt) : new Date(),
          })),
        });

        const allPeriodsToCreate: Prisma.PeriodAttendanceCreateManyInput[] = [];
        for (let i = 0; i < createdRecords.length; i += 1) {
          const created = createdRecords[i];
          const source = newRecordsInput[i];
          if (!created || !source) continue;
          counts.attendanceDaysCreated += 1;
          for (const p of source.periods) {
            allPeriodsToCreate.push({
              recordId: created.id,
              subjectId: p.subjectId,
              subjectName: p.subjectName,
              position: p.position,
              status: p.status,
            });
          }
        }

        if (allPeriodsToCreate.length > 0) {
          await tx.periodAttendance.createMany({ data: allPeriodsToCreate });
          counts.periodsCreated += allPeriodsToCreate.length;
        }
      }

      // 5. Notifications (deduplicated)
      const existingDateKeys = new Set(
        existingNotifications.map((n) => n.dateKey).filter((k): k is string => Boolean(k))
      );
      const existingSignatures = new Set(
        existingNotifications
          .filter((n) => !n.dateKey)
          .map((n) => `${n.kind}|${n.title}|${n.message}|${n.createdAt.toISOString()}`)
      );

      const notificationsToInsert: Prisma.NotificationCreateManyInput[] = [];
      for (const n of normalized.notifications) {
        if (n.dateKey) {
          if (existingDateKeys.has(n.dateKey)) continue;
          existingDateKeys.add(n.dateKey);
        } else {
          const createdIso = n.createdAt ?? "";
          const sig = `${n.kind}|${n.title}|${n.message}|${createdIso}`;
          if (existingSignatures.has(sig)) continue;
          existingSignatures.add(sig);
        }

        notificationsToInsert.push({
          studentId,
          kind: n.kind,
          title: n.title,
          message: n.message,
          dateKey: n.dateKey,
          read: n.read,
          createdAt: n.createdAt ? new Date(n.createdAt) : new Date(),
        });
      }

      if (notificationsToInsert.length > 0) {
        await tx.notification.createMany({
          data: notificationsToInsert,
        });
        counts.notificationsCreated = notificationsToInsert.length;
      }

      // 6. UserPreferences
      const cloudPrefs = student.preferences;
      if (!cloudPrefs) {
        await tx.userPreferences.create({
          data: {
            studentId,
            theme: normalized.preferences.theme,
            themeCustomized: normalized.preferences.theme !== DEFAULT_THEME,
          },
        });
        counts.preferencesUpdated = true;
      } else if (
        strategy === "prefer-local" ||
        (!cloudThemeCustomized && normalized.preferences.theme !== cloudPrefs.theme)
      ) {
        await tx.userPreferences.update({
          where: { studentId },
          data: {
            theme: normalized.preferences.theme,
            themeCustomized: true,
          },
        });
        counts.preferencesUpdated = true;
      }

      // 7. Record idempotent LocalMigration entry with audit summary & snapshot
      await tx.localMigration.create({
        data: {
          studentId,
          sourceHash,
          summary: localSummary as unknown as Prisma.InputJsonValue,
          snapshot: normalized as unknown as Prisma.InputJsonValue,
        },
      });

      // Bump sync versions so any other active sessions receive migrated data
      await tx.student.update({
        where: { id: studentId },
        data: {
          syncVersion: { increment: 1 },
          ...(counts.profileUpdated ? { profileVersion: { increment: 1 } } : {}),
          ...(counts.timetableCellsUpserted > 0 ? { timetableVersion: { increment: 1 } } : {}),
        },
      });

      return {
        status: "migrated",
        alreadyMigrated: false,
        sourceHash,
        migrated: counts,
        conflicts,
      };
    },
    { maxWait: 15000, timeout: 60000 }
  );
}
