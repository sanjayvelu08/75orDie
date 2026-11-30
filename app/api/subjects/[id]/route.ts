import { NextRequest, NextResponse } from "next/server";

import { bumpStudentSyncState, collectPeriodVersions } from "@/lib/app-data-server";
import prisma from "@/lib/prisma-client";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import { subjectUpdateSchema } from "@/lib/validation/app";

interface RouteParams {
  params: Promise<{ id: string }>;
}

function serializeSubject(subject: { id: string; name: string; createdAt: Date }) {
  return {
    id: subject.id,
    name: subject.name,
    createdAt: subject.createdAt.toISOString(),
  };
}

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ error: "Invalid subject ID." }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = subjectUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid subject name." },
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(
      async (tx) => {
        const existing = await tx.subject.findFirst({
          where: { id, studentId: auth.student.id },
        });
        if (!existing) {
          return { status: "not-found" as const };
        }

        if (
          parsed.data.expectedUpdatedAt &&
          existing.updatedAt.toISOString() !== parsed.data.expectedUpdatedAt
        ) {
          return {
            status: "conflict" as const,
            subject: existing,
          };
        }

        const duplicate = await tx.subject.findFirst({
          where: {
            id: { not: id },
            studentId: auth.student.id,
            name: { equals: parsed.data.name, mode: "insensitive" },
          },
        });
        if (duplicate) {
          return { status: "duplicate" as const };
        }

        const updated = await tx.subject.update({
          where: { id },
          data: { name: parsed.data.name },
        });

        await tx.periodAttendance.updateMany({
          where: {
            subjectId: id,
            record: { studentId: auth.student.id },
          },
          data: { subjectName: parsed.data.name },
        });

        const affectedPeriods = await tx.periodAttendance.findMany({
          where: {
            subjectId: id,
            record: { studentId: auth.student.id },
          },
          select: { id: true, updatedAt: true },
        });

        const bumped = await bumpStudentSyncState(tx, auth.student.id);

        return {
          status: "ok" as const,
          subject: updated,
          periodVersions: collectPeriodVersions(affectedPeriods),
          syncVersion: bumped.syncVersion,
        };
      }
    );

    if (result.status === "not-found") {
      return NextResponse.json({ error: "Subject not found." }, { status: 404 });
    }
    if (result.status === "conflict") {
      return NextResponse.json(
        {
          error: "This subject was updated on another device. Loaded the latest version.",
          code: "SUBJECT_CONFLICT",
          subject: serializeSubject(result.subject),
          subjectUpdatedAt: result.subject.updatedAt.toISOString(),
          syncVersion: auth.student.syncVersion,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (result.status === "duplicate") {
      return NextResponse.json(
        { error: "That subject already exists." },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        subject: serializeSubject(result.subject),
        subjectUpdatedAt: result.subject.updatedAt.toISOString(),
        periodVersions: result.periodVersions,
        syncVersion: result.syncVersion,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("PATCH /api/subjects/[id] failed:", error);
    return NextResponse.json({ error: "Unable to rename subject." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    if (!id?.trim()) {
      return NextResponse.json({ error: "Invalid subject ID." }, { status: 400 });
    }

    const expectedUpdatedAt = request.nextUrl.searchParams.get("expectedUpdatedAt");

    const outcome = await prisma.$transaction(
      async (tx) => {
        const existing = await tx.subject.findFirst({
          where: { id, studentId: auth.student.id },
        });
        if (!existing) return { status: "not-found" as const };

        if (
          expectedUpdatedAt &&
          existing.updatedAt.toISOString() !== expectedUpdatedAt
        ) {
          return { status: "conflict" as const, subject: existing };
        }

        // ON DELETE SET NULL preserves PeriodAttendance.subjectName history
        // and clears TimetableCell.subjectId / draftSubjectId cleanly.
        await tx.subject.delete({ where: { id } });

        await tx.timetableCell.deleteMany({
          where: {
            studentId: auth.student.id,
            subjectId: null,
            draftSubjectId: null,
          },
        });

        const bumped = await bumpStudentSyncState(tx, auth.student.id, {
          bumpTimetable: true,
        });

        return {
          status: "deleted" as const,
          syncVersion: bumped.syncVersion,
          timetableVersion: bumped.timetableVersion,
        };
      }
    );

    if (outcome.status === "not-found") {
      return NextResponse.json({ error: "Subject not found." }, { status: 404 });
    }
    if (outcome.status === "conflict") {
      return NextResponse.json(
        {
          error:
            "This subject was renamed on another device. Review the latest name before deleting.",
          code: "SUBJECT_CONFLICT",
          subject: serializeSubject(outcome.subject),
          subjectUpdatedAt: outcome.subject.updatedAt.toISOString(),
          syncVersion: auth.student.syncVersion,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        deletedId: id,
        syncVersion: outcome.syncVersion,
        timetableVersion: outcome.timetableVersion,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("DELETE /api/subjects/[id] failed:", error);
    return NextResponse.json({ error: "Unable to delete subject." }, { status: 500 });
  }
}
