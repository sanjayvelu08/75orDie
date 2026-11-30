import type { Weekday } from "@/types";

export const APP_NAME = "75orDie";
export const APP_VERSION = "1.0.0";
export const APP_DATA_VERSION = 1;

export const WEEKDAYS: { id: Weekday; label: string; short: string }[] = [
  { id: "Mon", label: "Monday", short: "Mon" },
  { id: "Tue", label: "Tuesday", short: "Tue" },
  { id: "Wed", label: "Wednesday", short: "Wed" },
  { id: "Thu", label: "Thursday", short: "Thu" },
  { id: "Fri", label: "Friday", short: "Fri" },
];

export const PERIODS = [1, 2, 3, 4, 5, 6, 7, 8] as const;

export const MAX_PERIODS_PER_DAY = PERIODS.length;

export const DAY_START_HOUR = 17; // 5 PM reminder check

export const THEME_OPTIONS = [
  { value: "dark", label: "Dark" },
  { value: "spiderman", label: "Spider-Man" },
  { value: "system", label: "System" },
] as const;

export function timetableKey(day: Weekday, period: number): string {
  return `${day}-P${period}`;
}
