/**
 * Shared attendance maths, status labels and colours.
 *
 * Every screen that shows attendance uses these helpers so percentages, warning
 * colours, status labels and safe-bunk numbers can never disagree. The rules are
 * global and follow SSN's course-wise 75% eligibility bands; they do not depend
 * on the active theme.
 */

/** Attendance target required per course. */
export const ATTENDANCE_TARGET = 75;

/** Below this value attendance is critical; between it and the target it is a warning. */
export const ATTENDANCE_WARNING_THRESHOLD = 65;

/**
 * One soft muted coral red for every attendance value below 75%.
 * Warning (65–74.99%) and Critical (<65%) intentionally share this shade.
 */
export const ATTENDANCE_ALERT_COLOR = "#D77B7B";

/** Kept as named shades so every call site resolves to the same single red. */
export const ATTENDANCE_WARNING_COLORS = {
  light: ATTENDANCE_ALERT_COLOR,
  dark: ATTENDANCE_ALERT_COLOR,
  darkText: ATTENDANCE_ALERT_COLOR,
} as const;

export type AttendanceTone = "healthy" | "warning" | "critical" | "none";

export type AttendanceStatusLabel = "Safe" | "Warning" | "Critical" | "No data";

/** Counts for a set of periods; cancelled and unmarked periods never add to `total`. */
export interface AttendanceCounts {
  attended: number;
  absent: number;
  noClass: number;
  /** Attended + absent — the classes actually conducted. */
  total: number;
  /** `null` when nothing has been marked yet. */
  percentage: number | null;
}

/**
 * Counts only valid records. `no-class` (cancelled / mentor periods) is counted
 * separately and excluded from the percentage; unmarked (`null`) is ignored
 * entirely so it can never count as attended or absent.
 */
export function summarizeStatuses(
  statuses: ReadonlyArray<string | null | undefined>
): AttendanceCounts {
  let attended = 0;
  let absent = 0;
  let noClass = 0;

  for (const status of statuses) {
    if (status === "present") attended += 1;
    else if (status === "absent") absent += 1;
    else if (status === "no-class") noClass += 1;
  }

  const total = attended + absent;
  return {
    attended,
    absent,
    noClass,
    total,
    percentage: total > 0 ? (attended / total) * 100 : null,
  };
}

/**
 * Extra classes that can be missed while still keeping at least 75%.
 *
 * `safeBunks = max(0, floor(attended / 0.75 - conducted))`
 * evaluated as exact integer maths (attended / 0.75 === 4 * attended / 3).
 */
export function calculateSafeBunks(attended: number, conducted: number): number {
  if (conducted <= 0 || attended <= 0) return 0;
  return Math.max(0, Math.floor((4 * attended) / 3) - conducted);
}

/**
 * Consecutive classes that must be attended to get back to 75%.
 *
 * `recoveryClasses = max(0, ceil((0.75 * conducted - attended) / 0.25))`
 * which for whole class counts equals `max(0, 3 * conducted - 4 * attended)`.
 */
export function calculateRecoveryClasses(attended: number, conducted: number): number {
  if (conducted <= 0 || attended < 0) return 0;
  return Math.max(0, Math.ceil((0.75 * conducted - attended) / 0.25));
}

/** Maps an exact percentage to its status band (thresholds are inclusive downwards). */
export function getAttendanceTone(percentage: number | null): AttendanceTone {
  if (percentage === null || Number.isNaN(percentage)) return "none";
  if (percentage >= ATTENDANCE_TARGET) return "healthy";
  if (percentage >= ATTENDANCE_WARNING_THRESHOLD) return "warning";
  return "critical";
}

/** Short status word shown on every attendance card. */
export function getAttendanceStatusLabel(percentage: number | null): AttendanceStatusLabel {
  switch (getAttendanceTone(percentage)) {
    case "healthy":
      return "Safe";
    case "warning":
      return "Warning";
    case "critical":
      return "Critical";
    default:
      return "No data";
  }
}

/**
 * CSS colour for an attendance fill (progress bar, ring stroke).
 * Healthy values follow the active theme accent; warnings override it.
 */
export function getAttendanceColor(percentage: number | null): string {
  switch (getAttendanceTone(percentage)) {
    case "healthy":
      return "var(--accent)";
    case "warning":
    case "critical":
      return ATTENDANCE_ALERT_COLOR;
    default:
      return "var(--muted)";
  }
}

/** CSS colour for attendance text. Matches the fill colour for every band. */
export function getAttendanceTextColor(percentage: number | null): string {
  return getAttendanceColor(percentage);
}
