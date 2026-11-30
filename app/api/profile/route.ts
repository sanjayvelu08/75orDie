import { NextRequest, NextResponse } from "next/server";

import { bumpStudentSyncState } from "@/lib/app-data-server";
import prisma from "@/lib/prisma-client";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import { DEFAULT_THEME } from "@/lib/theme";
import { profileUpdateSchema } from "@/lib/validation/profile";

function serializeStudent(student: {
  id: string;
  name: string;
  department: string;
  createdAt: Date;
}) {
  return {
    id: student.id,
    name: student.name,
    department: student.department,
    createdAt: student.createdAt.toISOString(),
  };
}

export async function GET() {
  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    return NextResponse.json(
      {
        student: serializeStudent(auth.student),
        email: auth.user.email,
        sync: {
          syncVersion: auth.student.syncVersion,
          profileVersion: auth.student.profileVersion,
        },
      },
      {
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    console.error("GET /api/profile failed:", error);
    return NextResponse.json(
      { error: "Unable to load profile." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = profileUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid profile details." },
        { status: 400 }
      );
    }

    const { name, department, expectedProfileVersion } = parsed.data;

    const outcome = await prisma.$transaction(
      async (tx) => {
        const existing = await tx.student.findUnique({
          where: { userId: auth.user.id },
        });

        if (
          existing &&
          expectedProfileVersion !== undefined &&
          existing.profileVersion !== expectedProfileVersion
        ) {
          return {
            conflict: true as const,
            student: existing,
          };
        }

        const student = existing
          ? await tx.student.update({
              where: { id: existing.id },
              data: { name, department },
            })
          : await tx.student.create({
              data: {
                userId: auth.user.id,
                name,
                department,
                preferences: {
                  create: { theme: DEFAULT_THEME },
                },
              },
            });

        const bumped = await bumpStudentSyncState(tx, student.id, {
          bumpProfile: true,
        });

        await tx.user.update({
          where: { id: auth.user.id },
          data: { name },
        });

        return {
          conflict: false as const,
          student,
          syncVersion: bumped.syncVersion,
          profileVersion: bumped.profileVersion,
        };
      }
    );

    if (outcome.conflict) {
      return NextResponse.json(
        {
          error:
            "Profile was updated on another device. Loaded the latest details so your changes wouldn't overwrite them.",
          code: "PROFILE_CONFLICT",
          student: serializeStudent(outcome.student),
          sync: {
            syncVersion: outcome.student.syncVersion,
            profileVersion: outcome.student.profileVersion,
          },
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        student: serializeStudent(outcome.student),
        email: auth.user.email,
        sync: {
          syncVersion: outcome.syncVersion,
          profileVersion: outcome.profileVersion,
        },
      },
      {
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (error) {
    console.error("PATCH /api/profile failed:", error);
    return NextResponse.json(
      { error: "Unable to save profile." },
      { status: 500 }
    );
  }
}
