import { z } from "zod";

export const profileUpdateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name.")
    .max(80, "Name must be 80 characters or fewer."),
  department: z
    .string()
    .trim()
    .min(1, "Enter your department.")
    .max(80, "Department must be 80 characters or fewer."),
  expectedProfileVersion: z.number().int().positive().optional(),
});

export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
