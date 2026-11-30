import { z } from "zod";

import { MAX_PERIODS_PER_DAY, PERIODS, WEEKDAYS } from "@/lib/constants";
import { isValidDateKey } from "@/lib/date";
import { DEFAULT_THEME, normalizeThemePreference } from "@/lib/theme";
import type { AttendanceStatus, ThemePreference, Weekday } from "@/types";

const VALID_WEEKDAYS = new Set<string>(WEEKDAYS.map((d) => d.id));
const VALID_PERIODS = new Set<number>(PERIODS);
const VALID_STATUSES = new Set<string>(["present", "absent", "no-class"]);

const isoOrUndefined = z
  .string()
  .optional()
  .nullable()
  .transform((val) => {
    if (!val) return null;
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  });

const localStudentSchema = z
  .object({
    id: z.string().max(128).optional(),
    name: z.string().trim().max(80).optional().default(""),
    department: z.string().trim().max(80).optional().default(""),
    createdAt: isoOrUndefined,
  })
  .nullable()
  .optional();

const localSubjectSchema = z.object({
  id: z.string().trim().min(1, "Subject is missing an id.").max(128),
  name: z.string().trim().min(1, "Subject is missing a name.").max(80),
  createdAt: isoOrUndefined,
});

const assignmentsRecordSchema = z
  .record(z.string().max(32), z.string().max(128))
  .optional()
  .nullable();

const localTimetableSchema = z
  .object({
    assignments: assignmentsRecordSchema,
    saved: assignmentsRecordSchema,
    savedAt: isoOrUndefined,
  })
  .optional()
  .nullable();

const localPeriodSchema = z.object({
  id: z.string().max(128).optional(),
  position: z.number().int().min(1).max(MAX_PERIODS_PER_DAY),
  subjectId: z.string().max(128).optional().nullable().default(""),
  subjectName: z.string().trim().min(1, "Attendance period is missing a subject name.").max(120),
  status: z
    .union([z.enum(["present", "absent", "no-class"]), z.null()])
    .optional()
    .default(null),
});

const localAttendanceRecordSchema = z.object({
  id: z.string().max(128).optional(),
  date: z.string().refine((val) => isValidDateKey(val), {
    message: "Attendance record has an invalid YYYY-MM-DD calendar date.",
  }),
  periods: z.array(localPeriodSchema).max(MAX_PERIODS_PER_DAY),
  updatedAt: isoOrUndefined,
});

const localNotificationSchema = z.object({
  id: z.string().max(128).optional(),
  title: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1).max(1000),
  kind: z.enum(["reminder", "info"]).optional().default("info"),
  createdAt: isoOrUndefined,
  read: z.boolean().optional().default(false),
  dateKey: z.string().trim().max(120).optional().nullable(),
});

const localPreferencesSchema = z
  .object({
    theme: z.unknown().optional(),
  })
  .optional()
  .nullable();

export const rawLocalAppDataSchema = z.object({
  version: z.number().int().positive().optional().default(1),
  student: localStudentSchema,
  subjects: z.array(localSubjectSchema).max(200).optional().default([]),
  timetable: localTimetableSchema,
  attendance: z.array(localAttendanceRecordSchema).max(5000).optional().default([]),
  notifications: z.array(localNotificationSchema).max(5000).optional().default([]),
  preferences: localPreferencesSchema,
});

export const migrationExecuteRequestSchema = z.object({
  payload: rawLocalAppDataSchema,
  conflictStrategy: z.enum(["keep-cloud", "prefer-local"]).optional(),
  confirmConflicts: z.boolean().optional().default(false),
});

export interface NormalizedTimetableCellInput {
  key: string;
  day: Weekday;
  period: number;
  subjectId: string;
}

export interface NormalizedLocalPayload {
  version: number;
  student: {
    name: string;
    department: string;
    createdAt: string | null;
  } | null;
  subjects: Array<{
    id: string;
    name: string;
    createdAt: string | null;
  }>;
  timetable: {
    assignments: Record<string, string>;
    saved: Record<string, string> | null;
    savedAt: string | null;
  };
  attendance: Array<{
    date: string;
    updatedAt: string | null;
    periods: Array<{
      position: number;
      subjectId: string;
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
  preferences: {
    theme: ThemePreference;
  };
}

export interface LocalDataSummary {
  hasProfile: boolean;
  studentName: string;
  studentDepartment: string;
  subjectsCount: number;
  savedTimetableCellsCount: number;
  draftTimetableCellsCount: number;
  attendanceDaysCount: number;
  periodsCount: number;
  notificationsCount: number;
  theme: ThemePreference;
}

export function parseTimetableCellKey(key: string): { day: Weekday; period: number } | null {
  const match = /^(Mon|Tue|Wed|Thu|Fri)-P([1-8])$/.exec(key);
  if (!match) return null;
  const day = match[1];
  const period = Number(match[2]);
  if (!VALID_WEEKDAYS.has(day) || !VALID_PERIODS.has(period)) return null;
  return { day: day as Weekday, period };
}

function sanitizeAssignments(
  raw: Record<string, string> | null | undefined,
  validSubjectIds: Set<string>
): Record<string, string> {
  if (!raw) return {};
  const result: Record<string, string> = {};
  for (const key of Object.keys(raw).sort()) {
    const parsedKey = parseTimetableCellKey(key);
    const subjectId = raw[key];
    if (!parsedKey || typeof subjectId !== "string" || !validSubjectIds.has(subjectId)) {
      continue;
    }
    result[key] = subjectId;
  }
  return result;
}

export function normalizeLocalPayload(
  parsed: z.infer<typeof rawLocalAppDataSchema>
): NormalizedLocalPayload {
  // Deduplicate subjects case-insensitively while mapping duplicate local IDs
  const seenSubjectByLower = new Map<string, string>();
  const aliasSubjectId = new Map<string, string>();
  const subjects: NormalizedLocalPayload["subjects"] = [];

  for (const sub of parsed.subjects) {
    const lower = sub.name.toLowerCase();
    const existingId = seenSubjectByLower.get(lower);
    if (existingId) {
      aliasSubjectId.set(sub.id, existingId);
      continue;
    }
    seenSubjectByLower.set(lower, sub.id);
    aliasSubjectId.set(sub.id, sub.id);
    subjects.push({
      id: sub.id,
      name: sub.name,
      createdAt: sub.createdAt ?? null,
    });
  }

  const validSubjectIds = new Set(subjects.map((s) => s.id));
  const remapAssignments = (map: Record<string, string> | null | undefined) => {
    if (!map) return map ?? null;
    const remapped: Record<string, string> = {};
    for (const [k, sid] of Object.entries(map)) {
      const target = aliasSubjectId.get(sid) ?? sid;
      remapped[k] = target;
    }
    return sanitizeAssignments(remapped, validSubjectIds);
  };

  const assignments = remapAssignments(parsed.timetable?.assignments) ?? {};
  const saved = parsed.timetable?.saved ? remapAssignments(parsed.timetable.saved) : null;
  const savedAt = parsed.timetable?.savedAt ?? null;

  // Deduplicate attendance records by calendar dateKey (latest entry wins), preserving period order
  const byDate = new Map<string, NormalizedLocalPayload["attendance"][number]>();
  for (const rec of parsed.attendance) {
    if (rec.periods.length === 0) continue;
    const orderedPeriods = [...rec.periods]
      .sort((a, b) => a.position - b.position)
      .slice(0, MAX_PERIODS_PER_DAY)
      .map((p, idx) => ({
        position: idx + 1,
        subjectId: p.subjectId ? (aliasSubjectId.get(p.subjectId) ?? p.subjectId) : "",
        subjectName: p.subjectName,
        status: p.status && VALID_STATUSES.has(p.status) ? p.status : null,
      }));

    byDate.set(rec.date, {
      date: rec.date,
      updatedAt: rec.updatedAt ?? null,
      periods: orderedPeriods,
    });
  }

  const attendance = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));

  // Deduplicate notifications by dateKey (when present) or content signature
  const seenDateKeys = new Set<string>();
  const seenNoKeySigs = new Set<string>();
  const notifications: NormalizedLocalPayload["notifications"] = [];
  for (const n of parsed.notifications) {
    const dk = n.dateKey?.trim() || null;
    if (dk) {
      if (seenDateKeys.has(dk)) continue;
      seenDateKeys.add(dk);
    } else {
      const sig = `${n.kind}|${n.title}|${n.message}|${n.createdAt ?? ""}`;
      if (seenNoKeySigs.has(sig)) continue;
      seenNoKeySigs.add(sig);
    }
    notifications.push({
      kind: n.kind === "reminder" ? "reminder" : "info",
      title: n.title,
      message: n.message,
      read: Boolean(n.read),
      dateKey: dk,
      createdAt: n.createdAt ?? null,
    });
  }

  const student =
    parsed.student && (parsed.student.name.trim() || parsed.student.department.trim())
      ? {
          name: parsed.student.name.trim(),
          department: parsed.student.department.trim(),
          createdAt: parsed.student.createdAt ?? null,
        }
      : null;

  const theme = normalizeThemePreference(parsed.preferences?.theme, DEFAULT_THEME);

  return {
    version: parsed.version ?? 1,
    student,
    subjects,
    timetable: {
      assignments,
      saved,
      savedAt,
    },
    attendance,
    notifications,
    preferences: { theme },
  };
}

export function summarizeLocalPayload(data: NormalizedLocalPayload): LocalDataSummary {
  const periodsCount = data.attendance.reduce((sum, r) => sum + r.periods.length, 0);
  return {
    hasProfile: Boolean(data.student && (data.student.name || data.student.department)),
    studentName: data.student?.name ?? "",
    studentDepartment: data.student?.department ?? "",
    subjectsCount: data.subjects.length,
    savedTimetableCellsCount: Object.keys(data.timetable.saved ?? {}).length,
    draftTimetableCellsCount: Object.keys(data.timetable.assignments).length,
    attendanceDaysCount: data.attendance.length,
    periodsCount,
    notificationsCount: data.notifications.length,
    theme: data.preferences.theme,
  };
}

export function hasMeaningfulLocalData(data: NormalizedLocalPayload): boolean {
  const s = summarizeLocalPayload(data);
  return (
    s.hasProfile ||
    s.subjectsCount > 0 ||
    s.savedTimetableCellsCount > 0 ||
    s.draftTimetableCellsCount > 0 ||
    s.attendanceDaysCount > 0 ||
    s.notificationsCount > 0 ||
    s.theme !== DEFAULT_THEME
  );
}
