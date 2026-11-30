import { z } from "zod";

import { MAX_PERIODS_PER_DAY, PERIODS, WEEKDAYS } from "@/lib/constants";
import { isValidDateKey } from "@/lib/date";
import type { Weekday } from "@/types";

const VALID_WEEKDAYS = new Set<string>(WEEKDAYS.map((d) => d.id));
const VALID_PERIODS = new Set<number>(PERIODS);

export const subjectNameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a subject name.")
    .max(60, "Subject name must be 60 characters or fewer."),
});

export const subjectUpdateSchema = subjectNameSchema.extend({
  expectedUpdatedAt: z.string().trim().min(1).max(64).optional(),
});

export const timetableCellKeySchema = z
  .string()
  .refine((val) => parseValidTimetableKey(val) !== null, {
    message: "Invalid timetable cell key.",
  });

export function parseValidTimetableKey(
  key: string
): { day: Weekday; period: number } | null {
  const match = /^(Mon|Tue|Wed|Thu|Fri)-P([1-8])$/.exec(key);
  if (!match) return null;
  const day = match[1];
  const period = Number(match[2]);
  if (!VALID_WEEKDAYS.has(day) || !VALID_PERIODS.has(period)) return null;
  return { day: day as Weekday, period };
}

export const timetablePatchCellSchema = z.object({
  cellKey: timetableCellKeySchema,
  subjectId: z.string().trim().min(1).max(128).nullable(),
  expectedPreviousSubjectId: z.string().trim().min(1).max(128).nullable().optional(),
  expectedTimetableVersion: z.number().int().positive().optional(),
});

export const timetablePutSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    assignments: z.record(z.string().max(32), z.string().trim().min(1).max(128)),
    expectedTimetableVersion: z.number().int().positive().optional(),
  }),
  z.object({
    action: z.literal("cancel"),
  }),
]);

export const dateKeySchema = z
  .string()
  .refine((val) => isValidDateKey(val), {
    message: "Invalid calendar date (expected YYYY-MM-DD).",
  });

export const attendanceAddPeriodSchema = z.object({
  dateKey: dateKeySchema,
  subjectId: z.string().trim().min(1, "Select a subject.").max(128),
  clientRequestId: z.string().trim().min(1).max(128).optional(),
});

export const attendanceStatusSchema = z.enum(["present", "absent", "no-class"]);

export const periodPatchSchema = z
  .object({
    status: z.union([attendanceStatusSchema, z.null()]).optional(),
    subjectId: z.string().trim().min(1).max(128).optional(),
    expectedUpdatedAt: z.string().trim().min(1).max(64).optional(),
  })
  .refine((data) => data.status !== undefined || data.subjectId !== undefined, {
    message: "Provide a status or subject update.",
  });

export const notificationCreateSchema = z.object({
  kind: z.enum(["reminder", "info"]).default("reminder"),
  title: z.string().trim().min(1).max(200),
  message: z.string().trim().min(1).max(1000),
  dateKey: z.string().trim().min(1).max(120).nullable().optional(),
});

export const preferencesUpdateSchema = z.object({
  theme: z.enum(["dark", "spiderman", "system"]),
});

export const MAX_PERIODS_LIMIT = MAX_PERIODS_PER_DAY;
