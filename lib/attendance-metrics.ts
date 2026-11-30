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

/** Warning colours are fixed for every theme. */
export const ATTENDANCE_WARNING_COLORS = {
  /** 65% to below 75%. */
  light: "#FCA5A5",
  /** Below 65% used for fills, bars and the overall ring stroke. */
  dark: "#991B1B",
  /**
   * Readable text tone for the critical band.
   * #991B1B is only ~1.7:1 against the dark card surfaces, so text, labels and
   * the ring number use this lighter shade of the same dark red while every
   * fill keeps the mandated #991B1B.
   */
  darkText: "#F87171",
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
      return ATTENDANCE_WARNING_COLORS.light;
    case "critical":
      return ATTENDANCE_WARNING_COLORS.dark;
    default:
      return "var(--muted)";
  }
}

/**
 * CSS colour for attendance text (percentage figures, recovery labels).
 * Same bands as the fill, but critical uses the readable text shade.
 */
export function getAttendanceTextColor(percentage: number | null): string {
  switch (getAttendanceTone(percentage)) {
    case "healthy":
      return "var(--accent)";
    case "warning":
      return ATTENDANCE_WARNING_COLORS.light;
    case "critical":
      return ATTENDANCE_WARNING_COLORS.darkText;
    default:
      return "var(--muted)";
  }
}
