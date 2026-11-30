import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";

import {
  collectPeriodVersions,
  ISO_TIMESTAMP_SQL,
  noonUtcFromDateKey,
  serializeAttendanceRecord,
} from "@/lib/app-data-server";
import prisma from "@/lib/prisma-client";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import { createId } from "@/lib/utils";
import {
  attendanceAddPeriodSchema,
  dateKeySchema,
  MAX_PERIODS_LIMIT,
} from "@/lib/validation/app";

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const dateParam = request.nextUrl.searchParams.get("date");
    if (dateParam !== null) {
      const parsedDate = dateKeySchema.safeParse(dateParam);
      if (!parsedDate.success) {
        return NextResponse.json(
          { error: parsedDate.error.issues[0]?.message ?? "Invalid date parameter." },
          { status: 400 }
        );
      }

      const record = await prisma.attendanceRecord.findUnique({
        where: {
          studentId_dateKey: {
            studentId: auth.student.id,
            dateKey: parsedDate.data,
          },
        },
        include: {
          periods: { orderBy: { position: "asc" } },
        },
      });

      const periodVersions = record ? collectPeriodVersions(record.periods) : {};

      return NextResponse.json(
        {
          record: record ? serializeAttendanceRecord(record) : null,
          records: record ? [serializeAttendanceRecord(record)] : [],
          periodVersions,
          syncVersion: auth.student.syncVersion,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const records = await prisma.attendanceRecord.findMany({
      where: { studentId: auth.student.id },
      orderBy: { dateKey: "asc" },
      include: {
        periods: { orderBy: { position: "asc" } },
      },
    });

    const periodVersions: Record<string, string> = {};
    for (const record of records) {
      Object.assign(periodVersions, collectPeriodVersions(record.periods));
    }

    return NextResponse.json(
      {
        records: records.map(serializeAttendanceRecord),
        periodVersions,
        syncVersion: auth.student.syncVersion,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("GET /api/attendance failed:", error);
    return NextResponse.json(
      { error: "Unable to load attendance." },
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

    const parsed = attendanceAddPeriodSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid attendance input." },
        { status: 400 }
      );
    }

    const { dateKey, subjectId, clientRequestId } = parsed.data;
    const now = new Date();
    const noonDate = noonUtcFromDateKey(dateKey);
    const candidateRecordId = createId("rec");
    const candidatePeriodId = createId("per");

    // One statement instead of an interactive transaction with two round trips:
    // subject ownership + record upsert + duplicate guard + period insert +
    // sync bump + the resulting record snapshot.
    const [row] = await prisma.$queryRaw<
      Array<{
        status: "created" | "deduplicated" | "full" | "subject-not-found";
        dupPeriodId: string | null;
        recordId: string | null;
        recordUpdatedAt: string | null;
        syncVersion: number;
        periods: string;
      }>
    >(Prisma.sql`
      WITH sub AS (
        SELECT "id", "name"
        FROM "Subject"
        WHERE "id" = ${subjectId} AND "studentId" = ${auth.student.id}
        LIMIT 1
      ),
      rec AS (
        INSERT INTO "AttendanceRecord" ("id", "studentId", "date", "dateKey", "createdAt", "updatedAt")
        SELECT ${candidateRecordId}, ${auth.student.id}, ${noonDate}, ${dateKey}, ${now}, ${now}
        WHERE EXISTS (SELECT 1 FROM sub)
        ON CONFLICT ("studentId", "dateKey") DO UPDATE
          SET "updatedAt" = ${now}
        RETURNING "id", "updatedAt"
      ),
      existing AS (
        SELECT "id", "position", "subjectId", "subjectName", "status", "clientRequestId", "updatedAt"
        FROM "PeriodAttendance"
        WHERE "recordId" = (SELECT "id" FROM rec)
      ),
      dup AS (
        SELECT "id"
        FROM existing
        WHERE ${clientRequestId ?? null}::text IS NOT NULL
          AND "clientRequestId" = ${clientRequestId ?? null}::text
        LIMIT 1
      ),
      cnt AS (
        SELECT count(*)::int AS total FROM existing
      ),
      inserted AS (
        INSERT INTO "PeriodAttendance" (
          "id", "recordId", "subjectId", "subjectName", "position", "status", "clientRequestId", "createdAt", "updatedAt"
        )
        SELECT
          ${candidatePeriodId},
          (SELECT "id" FROM rec),
          (SELECT "id" FROM sub),
          (SELECT "name" FROM sub),
          (SELECT total FROM cnt) + 1,
          NULL,
          ${clientRequestId ?? null}::text,
          ${now},
          ${now}
        WHERE (SELECT "id" FROM rec) IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM dup)
          AND (SELECT total FROM cnt) < ${MAX_PERIODS_LIMIT}::int
        RETURNING "id", "position", "subjectId", "subjectName", "status", "updatedAt"
      ),
      bumped AS (
        UPDATE "Student"
        SET "syncVersion" = "syncVersion" + 1
        WHERE "id" = ${auth.student.id} AND EXISTS (SELECT 1 FROM inserted)
        RETURNING "syncVersion"
      )
      SELECT
        CASE
          WHEN NOT EXISTS (SELECT 1 FROM sub) THEN 'subject-not-found'
          WHEN EXISTS (SELECT 1 FROM dup) THEN 'deduplicated'
          WHEN (SELECT total FROM cnt) >= ${MAX_PERIODS_LIMIT}::int THEN 'full'
          ELSE 'created'
        END AS "status",
        (SELECT "id" FROM dup) AS "dupPeriodId",
        (SELECT "id" FROM rec) AS "recordId",
        (
          SELECT to_char("updatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)})
          FROM rec
        ) AS "recordUpdatedAt",
        COALESCE(
          (SELECT "syncVersion" FROM bumped),
          (SELECT "syncVersion" FROM "Student" WHERE "id" = ${auth.student.id}),
          ${auth.student.syncVersion}
        )::int AS "syncVersion",
        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'id', p."id",
                'position', p."position",
                'subjectId', p."subjectId",
                'subjectName', p."subjectName",
                'status', p."status",
                'updatedAt', to_char(p."updatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)})
              )
              ORDER BY p."position" ASC
            )
            FROM (
              SELECT "id", "position", "subjectId", "subjectName", "status", "updatedAt" FROM existing
              UNION ALL
              SELECT "id", "position", "subjectId", "subjectName", "status", "updatedAt" FROM inserted
            ) p
          ),
          '[]'::json
        )::text AS "periods"
    `);

    if (!row || row.status === "subject-not-found") {
      return NextResponse.json({ error: "Subject not found." }, { status: 404 });
    }
    if (row.status === "full") {
      return NextResponse.json(
        { error: "All 8 periods are already added for this day." },
        { status: 400 }
      );
    }

    const rawPeriods = JSON.parse(row.periods) as Array<{
      id: string;
      position: number;
      subjectId: string | null;
      subjectName: string;
      status: string | null;
      updatedAt: string;
    }>;

    const normalizedPeriods = rawPeriods.map((period) => ({
      id: period.id,
      position: Number(period.position),
      subjectId: period.subjectId,
      subjectName: period.subjectName,
      status: period.status,
    }));

    const record = serializeAttendanceRecord({
      id: row.recordId ?? candidateRecordId,
      dateKey,
      updatedAt: row.recordUpdatedAt ? new Date(row.recordUpdatedAt) : now,
      periods: normalizedPeriods,
    });

    const periodVersions: Record<string, string> = {};
    for (const period of rawPeriods) {
      periodVersions[period.id] = period.updatedAt;
    }

    if (row.status === "deduplicated") {
      return NextResponse.json(
        {
          record,
          periodId: row.dupPeriodId,
          deduplicated: true,
          periodVersions,
          syncVersion: row.syncVersion,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        record,
        periodId: candidatePeriodId,
        deduplicated: false,
        periodVersions,
        syncVersion: row.syncVersion,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("POST /api/attendance failed:", error);
    return NextResponse.json(
      { error: "Unable to add attendance period." },
      { status: 500 }
    );
  }
}
