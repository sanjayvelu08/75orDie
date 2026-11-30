import { headers } from "next/headers";

import { getAuth } from "@/lib/auth";
import prisma, { withDbRetry } from "@/lib/prisma-client";
import { DEFAULT_THEME } from "@/lib/theme";

export interface AuthenticatedContext {
  user: {
    id: string;
    email: string;
    name: string;
  };
  student: {
    id: string;
    userId: string;
    name: string;
    department: string;
    createdAt: Date;
    updatedAt: Date;
    timetableSavedAt: Date | null;
    syncVersion: number;
    profileVersion: number;
    timetableVersion: number;
  };
}

export async function getServerSession() {
  const requestHeaders = await headers();
  return withDbRetry(() =>
    getAuth().api.getSession({
      headers: requestHeaders,
    })
  );
}

export async function ensureStudentForUser(userId: string) {
  // Read first: the profile almost always exists, and Prisma's upsert compiles
  // to several statements (SELECT + INSERT/UPDATE), which is expensive at
  // ~0.5s of round-trip latency per statement.
  const existing = await withDbRetry(() => prisma.student.findUnique({ where: { userId } }));
  if (existing) return existing;

  return withDbRetry(() =>
    prisma.student.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
        name: "",
        department: "",
        preferences: {
          create: {
            theme: DEFAULT_THEME,
          },
        },
      },
    })
  );
}

export async function getAuthenticatedContext(): Promise<AuthenticatedContext | null> {
  const session = await getServerSession();
  if (!session?.user?.id) return null;

  const student = await ensureStudentForUser(session.user.id);
  if (!student.userId) return null;

  return {
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
    },
    student: {
      id: student.id,
      userId: student.userId,
      name: student.name,
      department: student.department,
      createdAt: student.createdAt,
      updatedAt: student.updatedAt,
      timetableSavedAt: student.timetableSavedAt,
      syncVersion: student.syncVersion,
      profileVersion: student.profileVersion,
      timetableVersion: student.timetableVersion,
    },
  };
}
