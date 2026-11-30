import type {
  AppData,
  AppNotification,
  AttendanceRecord,
  AttendanceStatus,
  PeriodAttendance,
  Student,
  Subject,
  TimetableAssignments,
} from "@/types";
import { APP_DATA_VERSION, APP_VERSION } from "@/lib/constants";
import { isValidDateKey, toDateKey } from "@/lib/date";
import { createEmptyAppData } from "@/lib/storage";
import { DEFAULT_THEME, normalizeThemePreference } from "@/lib/theme";

const STATUSES: AttendanceStatus[] = ["present", "absent", "no-class"];

interface BackupFile {
  kind: "75ordie-backup";
  appVersion: string;
  exportedAt: string;
  data: AppData;
}

export function createBackup(data: AppData): BackupFile {
  return {
    kind: "75ordie-backup",
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
}

export function serializeBackup(data: AppData): string {
  return JSON.stringify(createBackup(data), null, 2);
}

export function backupFileName(): string {
  return `75ordie-backup-${toDateKey(new Date())}.json`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(message: string): never {
  throw new Error(message);
}

function readStudent(value: unknown): Student | null {
  // An account that has been reset can export an empty profile; that is a
  // valid backup and restores as "no profile" rather than failing.
  if (value === undefined || value === null) return null;
  if (!isPlainObject(value)) fail("The backup is missing student details.");
  const { id, name, department, createdAt } = value;
  const studentName = typeof name === "string" ? name.trim() : "";
  const studentDepartment = typeof department === "string" ? department.trim() : "";
  if (!studentName && !studentDepartment) return null;
  if (!studentName) fail("The backup has an invalid student name.");
  if (!studentDepartment) fail("The backup has an invalid department.");
  return {
    id: typeof id === "string" && id ? id : "student_imported",
    name: studentName,
    department: studentDepartment,
    createdAt: typeof createdAt === "string" ? createdAt : new Date().toISOString(),
  };
}

function readSubjects(value: unknown): Subject[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail("The backup's subjects list is invalid.");

  return value.map((entry, index) => {
    if (!isPlainObject(entry)) fail(`Subject ${index + 1} in the backup is invalid.`);
    const { id, name, createdAt } = entry;
    if (typeof id !== "string" || !id) fail(`Subject ${index + 1} is missing an id.`);
    if (typeof name !== "string" || !name.trim()) {
      fail(`Subject ${index + 1} is missing a name.`);
    }
    return {
      id,
      name: name.trim(),
      createdAt: typeof createdAt === "string" ? createdAt : new Date().toISOString(),
    };
  });
}

function readAssignments(value: unknown, subjectIds: Set<string>): TimetableAssignments {
  if (value === undefined || value === null) return {};
  if (!isPlainObject(value)) fail("The backup's timetable is invalid.");

  const assignments: TimetableAssignments = {};
  for (const [key, subjectId] of Object.entries(value)) {
    if (typeof subjectId !== "string") fail(`Timetable cell ${key} is invalid.`);
    // Drop references to subjects that no longer exist instead of importing
    // dangling ids.
    if (subjectIds.has(subjectId)) assignments[key] = subjectId;
  }
  return assignments;
}

function readTimetable(value: unknown, subjectIds: Set<string>) {
  if (value === undefined || value === null) {
    return { assignments: {}, saved: null, savedAt: null };
  }
  if (!isPlainObject(value)) fail("The backup's timetable is invalid.");

  const savedValue = value.saved;
  const saved =
    savedValue === undefined || savedValue === null
      ? null
      : readAssignments(savedValue, subjectIds);

  return {
    assignments: readAssignments(value.assignments, subjectIds),
    saved,
    savedAt: typeof value.savedAt === "string" ? value.savedAt : null,
  };
}

function readPeriod(value: unknown, index: number): PeriodAttendance {
  if (!isPlainObject(value)) fail(`Attendance period ${index + 1} is invalid.`);
  const { id, position, subjectId, subjectName, status } = value;

  if (typeof id !== "string" || !id) fail(`Attendance period ${index + 1} is missing an id.`);
  if (typeof subjectId !== "string" || !subjectId) {
    fail(`Attendance period ${index + 1} is missing a subject.`);
  }
  if (typeof subjectName !== "string" || !subjectName.trim()) {
    fail(`Attendance period ${index + 1} is missing a subject name.`);
  }
  if (status !== null && !STATUSES.includes(status as AttendanceStatus)) {
    fail(`Attendance period ${index + 1} has an unknown status.`);
  }

  return {
    id,
    position:
      typeof position === "number" && Number.isFinite(position) ? position : index + 1,
    subjectId,
    subjectName: subjectName.trim(),
    status: (status as AttendanceStatus | null) ?? null,
  };
}

function readRecord(value: unknown, index: number): AttendanceRecord {
  if (!isPlainObject(value)) fail(`Attendance record ${index + 1} is invalid.`);
  const { id, date, periods, updatedAt } = value;

  if (typeof date !== "string" || !isValidDateKey(date)) {
    fail(`Attendance record ${index + 1} has an invalid date.`);
  }
  if (!Array.isArray(periods)) {
    fail(`Attendance record ${index + 1} has an invalid periods list.`);
  }

  return {
    id: typeof id === "string" && id ? id : `record_${date}`,
    date,
    periods: periods.map(readPeriod),
    updatedAt: typeof updatedAt === "string" ? updatedAt : new Date().toISOString(),
  };
}

function readNotifications(value: unknown): AppNotification[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) fail("The backup's notifications list is invalid.");

  return value.map((entry, index) => {
    if (!isPlainObject(entry)) fail(`Notification ${index + 1} is invalid.`);
    const { id, title, message, kind, createdAt, read, dateKey } = entry;
    if (typeof title !== "string" || typeof message !== "string") {
      fail(`Notification ${index + 1} is missing its content.`);
    }
    return {
      id: typeof id === "string" && id ? id : `notification_${index + 1}`,
      title,
      message,
      kind: kind === "reminder" ? "reminder" : "info",
      createdAt: typeof createdAt === "string" ? createdAt : new Date().toISOString(),
      read: Boolean(read),
      dateKey: typeof dateKey === "string" ? dateKey : undefined,
    };
  });
}

/**
 * Validates an exported backup and returns normalised app data.
 * Throws a user-facing error message when the structure is wrong.
 */
export function parseBackup(raw: string): AppData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail("That file isn't valid JSON.");
  }

  if (!isPlainObject(parsed)) fail("That file doesn't look like a 75orDie backup.");

  const source = isPlainObject(parsed.data) ? parsed.data : parsed;
  if (parsed.kind !== undefined && parsed.kind !== "75ordie-backup") {
    fail("That file isn't a 75orDie backup.");
  }

  const student = readStudent(source.student);
  const subjects = readSubjects(source.subjects);
  const subjectIds = new Set(subjects.map((subject) => subject.id));
  const timetable = readTimetable(source.timetable, subjectIds);

  if (source.attendance !== undefined && !Array.isArray(source.attendance)) {
    fail("The backup's attendance history is invalid.");
  }
  const attendance = (source.attendance as unknown[] | undefined)?.map(readRecord) ?? [];

  const preferences = isPlainObject(source.preferences) ? source.preferences : {};
  const theme = normalizeThemePreference(preferences.theme, DEFAULT_THEME);

  return {
    ...createEmptyAppData(),
    version: APP_DATA_VERSION,
    student,
    subjects,
    timetable,
    attendance: attendance.sort((a, b) => a.date.localeCompare(b.date)),
    notifications: readNotifications(source.notifications),
    preferences: { theme },
  };
}
