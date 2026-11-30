import { NextRequest, NextResponse } from "next/server";

import { executeLocalMigration } from "@/lib/migration-service";
import prisma from "@/lib/prisma-client";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import {
  migrationExecuteRequestSchema,
  normalizeLocalPayload,
} from "@/lib/validation/migration";

export async function GET() {
  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const [studentData, migrations] = await Promise.all([
      prisma.student.findUnique({
        where: { id: auth.student.id },
        select: {
          id: true,
          name: true,
          department: true,
          timetableSavedAt: true,
          subjects: {
            orderBy: { createdAt: "asc" },
            select: { id: true, name: true, createdAt: true },
          },
          timetableCells: {
            orderBy: [{ day: "asc" }, { period: "asc" }],
            select: {
              day: true,
              period: true,
              subjectId: true,
              draftSubjectId: true,
            },
          },
          records: {
            orderBy: { dateKey: "asc" },
            include: {
              periods: {
                orderBy: { position: "asc" },
                select: {
                  id: true,
                  position: true,
                  subjectId: true,
                  subjectName: true,
                  status: true,
                },
              },
            },
          },
          notifications: {
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              kind: true,
              title: true,
              message: true,
              dateKey: true,
              read: true,
              createdAt: true,
            },
          },
          preferences: {
            select: { theme: true, themeCustomized: true },
          },
        },
      }),
      prisma.localMigration.findMany({
        where: { studentId: auth.student.id },
        orderBy: { importedAt: "desc" },
        select: { id: true, sourceHash: true, summary: true, importedAt: true },
      }),
    ]);

    if (!studentData) {
      return NextResponse.json({ error: "Student profile not found." }, { status: 404 });
    }

    return NextResponse.json(
      {
        student: {
          id: studentData.id,
          name: studentData.name,
          department: studentData.department,
          timetableSavedAt: studentData.timetableSavedAt,
        },
        subjects: studentData.subjects,
        timetableCells: studentData.timetableCells,
        attendance: studentData.records.map((r) => ({
          id: r.id,
          date: r.dateKey,
          updatedAt: r.updatedAt.toISOString(),
          periods: r.periods,
        })),
        notifications: studentData.notifications,
        preferences: studentData.preferences,
        migrations,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("GET /api/migration/local failed:", error);
    return NextResponse.json(
      { error: "Unable to read migrated data." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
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

    const parsed = migrationExecuteRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Local data format is invalid." },
        { status: 400 }
      );
    }

    const normalized = normalizeLocalPayload(parsed.data.payload);
    const result = await executeLocalMigration({
      userId: auth.user.id,
      studentId: auth.student.id,
      normalized,
      conflictStrategy: parsed.data.conflictStrategy,
      confirmConflicts: parsed.data.confirmConflicts,
    });

    if (result.status === "conflict") {
      return NextResponse.json(
        {
          error:
            "Existing cloud data conflicts with local device data. Confirm how to resolve conflicts before migrating.",
          ...result,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("POST /api/migration/local failed:", error);
    return NextResponse.json(
      { error: "Unable to migrate local data safely. Your local data was preserved." },
      { status: 500 }
    );
  }
}
