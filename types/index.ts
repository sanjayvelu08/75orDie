/**
 * Domain types for 75orDie.
 *
 * These shapes intentionally mirror the Prisma schema in `prisma/schema.prisma`
 * so the localStorage repository can later be replaced by server actions that
 * read/write PostgreSQL without touching any UI component.
 */

export type ThemePreference = "dark" | "spiderman" | "system";

export type Weekday = "Mon" | "Tue" | "Wed" | "Thu" | "Fri";

export type AttendanceStatus = "present" | "absent" | "no-class";

export interface Student {
  id: string;
  name: string;
  department: string;
  createdAt: string;
}

export interface Subject {
  id: string;
  name: string;
  createdAt: string;
}

/** Maps a timetable cell key (`"Mon-P1"`) to a subject id. */
export type TimetableAssignments = Record<string, string>;

export interface Timetable {
  /** The grid currently being edited. */
  assignments: TimetableAssignments;
  /** Last explicitly saved grid, preserved while the draft changes. */
  saved: TimetableAssignments | null;
  savedAt: string | null;
}

export interface PeriodAttendance {
  id: string;
  /** 1-based, sequential in the order subjects were added for that day. */
  position: number;
  subjectId: string;
  /** Snapshot so history survives renaming or deleting a subject. */
  subjectName: string;
  status: AttendanceStatus | null;
}

export interface AttendanceRecord {
  id: string;
  /** Local calendar day, `YYYY-MM-DD`. */
  date: string;
  periods: PeriodAttendance[];
  updatedAt: string;
}

export type NotificationKind = "reminder" | "info";

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  kind: NotificationKind;
  createdAt: string;
  read: boolean;
  /** Dedupe key, e.g. `day-reminder:2026-11-28`. */
  dateKey?: string;
}

export interface UserPreferences {
  theme: ThemePreference;
}

/** Requirement-facing alias; `AppNotification` avoids clashing with the DOM type. */
export type Notification = AppNotification;

export interface AppData {
  version: number;
  student: Student | null;
  subjects: Subject[];
  timetable: Timetable;
  attendance: AttendanceRecord[];
  notifications: AppNotification[];
  preferences: UserPreferences;
}

export interface SubjectAttendanceSummary {
  subjectId: string;
  subjectName: string;
  attended: number;
  absent: number;
  noClass: number;
  /** Attended + absent (no-class periods are not held). */
  total: number;
  /** `null` when no class has been marked yet. */
  percentage: number | null;
}

export interface OverallAttendanceSummary {
  attended: number;
  absent: number;
  noClass: number;
  total: number;
  percentage: number | null;
}

export type DayState = "complete" | "incomplete" | "empty" | "future";
