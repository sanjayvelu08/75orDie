import { z } from "zod";

import { MAX_PERIODS_PER_DAY } from "@/lib/constants";
import { isValidDateKey } from "@/lib/date";
import { DEFAULT_THEME, normalizeThemePreference } from "@/lib/theme";
import type { AttendanceStatus, ThemePreference } from "@/types";

const TIMETABLE_KEY = /^(Mon|Tue|Wed|Thu|Fri)-P[1-8]$/;

const isoString = z
  .string()
  .max(64)
  .refine((value) => !Number.isNaN(new Date(value).getTime()), {
    message: "Timestamps must be valid ISO dates.",
  });

const subjectSchema = z.object({
  id: z.string().max(128).optional().nullable(),
  name: z.string().trim().min(1).max(60),
  createdAt: isoString.optional().nullable(),
});

const assignmentsSchema = z
  .record(z.string().max(32), z.string().max(128))
  .refine((value) => Object.keys(value).every((key) => TIMETABLE_KEY.test(key)), {
    message: "The backup contains an invalid timetable cell key.",
  });

const timetableSchema = z.object({
  assignments: assignmentsSchema.optional().default({}),
  saved: assignmentsSchema.optional().nullable(),
  savedAt: isoString.optional().nullable(),
});

const periodSchema = z.object({
  id: z.string().max(128).optional().nullable(),
  position: z.number().int().min(1).max(MAX_PERIODS_PER_DAY).optional(),
  subjectId: z.string().max(128).optional().nullable(),
  subjectName: z.string().trim().min(1).max(120),
  status: z
    .enum(["present", "absent", "no-class"])
    .optional()
    .nullable(),
});

const recordSchema = z.object({
  id: z.string().max(128).optional().nullable(),
  date: z
    .string()
    .refine((value) => isValidDateKey(value), {
      message: "Attendance days must use the YYYY-MM-DD calendar format.",
    }),
  updatedAt: isoString.optional().nullable(),
  periods: z.array(periodSchema).max(MAX_PERIODS_PER_DAY).default([]),
});

const notificationSchema = z.object({
  id: z.string().max(128).optional().nullable(),
  kind: z.enum(["reminder", "info"]).optional().default("info"),
  title: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1).max(1000),
  createdAt: isoString.optional().nullable(),
  read: z.boolean().optional().default(false),
  dateKey: z.string().trim().max(120).optional().nullable(),
});

const studentSchema = z
  .object({
    name: z.string().trim().max(80).optional().default(""),
    department: z.string().trim().max(80).optional().default(""),
    createdAt: isoString.optional().nullable(),
  })
  .nullable()
  .optional();

export const backupDataSchema = z.object({
  version: z.number().int().positive().optional(),
  student: studentSchema,
  subjects: z.array(subjectSchema).max(200).optional().default([]),
  timetable: timetableSchema.optional().nullable(),
  attendance: z.array(recordSchema).max(5000).optional().default([]),
  notifications: z.array(notificationSchema).max(5000).optional().default([]),
  preferences: z
    .object({ theme: z.unknown().optional() })
    .nullable()
    .optional(),
});

/** Client sends the already-previewed payload; the server re-validates it. */
export const backupImportRequestSchema = z.object({
  data: backupDataSchema,
});

export type BackupDataInput = z.infer<typeof backupDataSchema>;

export interface NormalizedBackup {
  student: { name: string; department: string } | null;
  subjects: Array<{ sourceId: string | null; name: string }>;
  assignments: Record<string, string>;
  saved: Record<string, string> | null;
  savedAt: string | null;
  attendance: Array<{
    date: string;
    periods: Array<{
      sourceSubjectId: string | null;
      subjectName: string;
      status: AttendanceStatus | null;
    }>;
  }>;
  notifications: Array<{
    kind: "reminder" | "info";
    title: string;
    message: string;
    read: boolean;
    dateKey: string | null;
    createdAt: string | null;
  }>;
  theme: ThemePreference | null;
}

/**
 * Server-side normalisation for a restore: deduplicates subjects (case
 * insensitive), keeps the latest entry per attendance day, deduplicates
 * notifications by dedupe key and keeps only well-formed timetable cells.
 * Timetable values stay as *source* subject ids; the service remaps them to
 * freshly generated ids so imported rows never collide with other accounts.
 */
export function normalizeBackup(input: BackupDataInput): NormalizedBackup {
  const subjectIdByName = new Map<string, string | null>();
  const subjects: NormalizedBackup["subjects"] = [];
  for (const subject of input.subjects) {
    const key = subject.name.trim().toLowerCase();
    if (subjectIdByName.has(key)) continue;
    subjectIdByName.set(key, subject.id ?? null);
    subjects.push({ sourceId: subject.id ?? null, name: subject.name.trim() });
  }

  const knownIds = new Set(subjects.map((s) => s.sourceId).filter((id): id is string => Boolean(id)));

  const keepKnown = (map: Record<string, string> | null | undefined) => {
    const result: Record<string, string> = {};
    if (!map) return result;
    for (const [key, subjectId] of Object.entries(map)) {
      if (knownIds.has(subjectId)) result[key] = subjectId;
    }
    return result;
  };

  const byDate = new Map<string, NormalizedBackup["attendance"][number]>();
  for (const record of input.attendance) {
    const periods = [...record.periods]
      .map((period, index) => ({ period, index }))
      .sort((a, b) => (a.period.position ?? a.index + 1) - (b.period.position ?? b.index + 1))
      .slice(0, MAX_PERIODS_PER_DAY)
      .map(({ period }) => ({
        sourceSubjectId:
          period.subjectId && knownIds.has(period.subjectId) ? period.subjectId : null,
        subjectName: period.subjectName.trim(),
        status: (period.status ?? null) as AttendanceStatus | null,
      }));

    if (periods.length === 0) continue;
    // Latest entry for a date wins, matching the migration conflict policy.
    byDate.set(record.date, { date: record.date, periods });
  }

  const seenDateKeys = new Set<string>();
  const notifications: NormalizedBackup["notifications"] = [];
  for (const notification of input.notifications) {
    const dateKey = notification.dateKey?.trim() || null;
    if (dateKey) {
      if (seenDateKeys.has(dateKey)) continue;
      seenDateKeys.add(dateKey);
    }
    notifications.push({
      kind: notification.kind === "reminder" ? "reminder" : "info",
      title: notification.title.trim(),
      message: notification.message.trim(),
      read: Boolean(notification.read),
      dateKey,
      createdAt: notification.createdAt ?? null,
    });
  }

  const student =
    input.student && (input.student.name.trim() || input.student.department.trim())
      ? {
          name: input.student.name.trim(),
          department: input.student.department.trim(),
        }
      : null;

  return {
    student,
    subjects,
    assignments: keepKnown(input.timetable?.assignments),
    saved: input.timetable?.saved ? keepKnown(input.timetable.saved) : null,
    savedAt: input.timetable?.savedAt ?? null,
    attendance: Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date)),
    notifications,
    theme: input.preferences
      ? normalizeThemePreference(input.preferences.theme, DEFAULT_THEME)
      : null,
  };
}
