import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";

import { ISO_TIMESTAMP_SQL, serializeAttendanceRecord } from "@/lib/app-data-server";
import prisma from "@/lib/prisma-client";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import { periodPatchSchema } from "@/lib/validation/app";

interface RouteParams {
  params: Promise<{ periodId: string }>;
}

interface RawPeriodRow {
  id: string;
  position: number;
  subjectId: string | null;
  subjectName: string;
  status: string | null;
  updatedAt: string;
}

function normalizePeriods(rawPeriods: RawPeriodRow[]) {
  return rawPeriods.map((period) => ({
    id: period.id,
    position: Number(period.position),
    subjectId: period.subjectId,
    subjectName: period.subjectName,
    status: period.status,
  }));
}

function parsePeriods(raw: string | null): RawPeriodRow[] {
  if (!raw) return [];
  return JSON.parse(raw) as RawPeriodRow[];
}

/** Version map in the same shape as collectPeriodVersions, from ISO strings. */
function toPeriodVersions(periods: RawPeriodRow[]): Record<string, string> {
  const versions: Record<string, string> = {};
  for (const period of periods) {
    versions[period.id] = period.updatedAt;
  }
  return versions;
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

    const { periodId } = await params;
    if (!periodId?.trim()) {
      return NextResponse.json({ error: "Invalid period ID." }, { status: 400 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = periodPatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid period update." },
        { status: 400 }
      );
    }

    const now = new Date();
    const hasStatusUpdate = parsed.data.status !== undefined;
    const nextStatus = parsed.data.status ?? null;
    const hasSubjectUpdate = parsed.data.subjectId !== undefined;
    const requestedSubjectId = parsed.data.subjectId ?? null;
    const expectedUpdatedAt = parsed.data.expectedUpdatedAt ?? null;

    // One statement: row lock + ownership + optimistic guard + update + sync
    // bump + resulting record snapshot. Previously an interactive transaction
    // with four round trips (~2s each on a high-latency link).
    const [row] = await prisma.$queryRaw<
      Array<{
        verdict: "ok" | "not-found" | "conflict" | "subject-not-found";
        recordId: string | null;
        dateKey: string | null;
        syncVersion: number;
        recordUpdatedAt: string | null;
        periods: string;
        currentPeriods: string;
      }>
    >(Prisma.sql`
      WITH target AS (
        SELECT
          pa."id" AS "periodId",
          pa."recordId" AS "recordId",
          pa."updatedAt" AS "periodUpdatedAt",
          ar."studentId" AS "studentId",
          ar."dateKey" AS "dateKey",
          s."id" AS "newSubjectId",
          s."name" AS "newSubjectName"
        FROM "PeriodAttendance" pa
        JOIN "AttendanceRecord" ar ON ar."id" = pa."recordId"
        LEFT JOIN "Subject" s
          ON ${hasSubjectUpdate}::boolean
         AND s."id" = ${requestedSubjectId}::text
         AND s."studentId" = ${auth.student.id}
        WHERE pa."id" = ${periodId}
        FOR UPDATE OF pa, ar
      ),
      verdict AS (
        SELECT CASE
          WHEN NOT EXISTS (SELECT 1 FROM target) THEN 'not-found'
          WHEN (SELECT "studentId" FROM target) <> ${auth.student.id} THEN 'not-found'
          WHEN ${expectedUpdatedAt}::text IS NOT NULL
            AND (SELECT to_char("periodUpdatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)}) FROM target)
              <> ${expectedUpdatedAt}::text
            THEN 'conflict'
          WHEN ${hasSubjectUpdate}::boolean AND (SELECT "newSubjectId" FROM target) IS NULL
            THEN 'subject-not-found'
          ELSE 'ok'
        END AS v
      ),
      touched_record AS (
        UPDATE "AttendanceRecord"
        SET "updatedAt" = ${now}
        WHERE (SELECT v FROM verdict) = 'ok'
          AND "id" = (SELECT "recordId" FROM target)
      ),
      updated_period AS (
        UPDATE "PeriodAttendance"
        SET
          "status" = CASE WHEN ${hasStatusUpdate}::boolean THEN ${nextStatus}::text ELSE "status" END,
          "subjectId" = CASE WHEN ${hasSubjectUpdate}::boolean THEN (SELECT "newSubjectId" FROM target) ELSE "subjectId" END,
          "subjectName" = CASE WHEN ${hasSubjectUpdate}::boolean THEN (SELECT "newSubjectName" FROM target) ELSE "subjectName" END,
          "updatedAt" = ${now}
        WHERE (SELECT v FROM verdict) = 'ok' AND "id" = ${periodId}
        RETURNING "id", "position", "subjectId", "subjectName", "status", "updatedAt"
      ),
      bumped AS (
        UPDATE "Student"
        SET "syncVersion" = "syncVersion" + 1
        WHERE "id" = ${auth.student.id} AND (SELECT v FROM verdict) = 'ok'
        RETURNING "syncVersion"
      ),
      current AS (
        SELECT COALESCE(
          json_agg(
            json_build_object(
              'id', p."id",
              'position', p."position",
              'subjectId', p."subjectId",
              'subjectName', p."subjectName",
              'status', p."status",
              'updatedAt', to_char(p."updatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)})
            )
            ORDER BY p."position" ASC
          ),
          '[]'::json
        )::text AS "periods"
        FROM "PeriodAttendance" p
        WHERE p."recordId" = (SELECT "recordId" FROM target)
      )
      SELECT
        (SELECT v FROM verdict) AS "verdict",
        (SELECT "recordId" FROM target) AS "recordId",
        (SELECT "dateKey" FROM target) AS "dateKey",
        COALESCE(
          (SELECT "syncVersion" FROM bumped),
          (SELECT "syncVersion" FROM "Student" WHERE "id" = ${auth.student.id}),
          ${auth.student.syncVersion}
        )::int AS "syncVersion",
        to_char(${now}::timestamptz AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)}) AS "recordUpdatedAt",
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
              SELECT "id", "position", "subjectId", "subjectName", "status", "updatedAt"
              FROM "PeriodAttendance"
              WHERE "recordId" = (SELECT "recordId" FROM target) AND "id" <> ${periodId}
              UNION ALL
              SELECT "id", "position", "subjectId", "subjectName", "status", "updatedAt"
              FROM updated_period
            ) p
          ),
          '[]'::json
        )::text AS "periods",
        (SELECT "periods" FROM current) AS "currentPeriods"
    `);

    if (!row || row.verdict === "not-found") {
      return NextResponse.json({ error: "Attendance period not found." }, { status: 404 });
    }

    if (row.verdict === "subject-not-found") {
      return NextResponse.json({ error: "Subject not found." }, { status: 404 });
    }

    const currentPeriods = parsePeriods(row.currentPeriods);

    if (row.verdict === "conflict") {
      return NextResponse.json(
        {
          error:
            "This period was updated on another device. Loaded the latest status so nothing is overwritten.",
          code: "ATTENDANCE_CONFLICT",
          record: row.recordId
            ? serializeAttendanceRecord({
                id: row.recordId,
                dateKey: row.dateKey ?? "",
                updatedAt: new Date(row.recordUpdatedAt ?? now),
                periods: normalizePeriods(currentPeriods),
              })
            : null,
          periodVersions: toPeriodVersions(currentPeriods),
          syncVersion: row.syncVersion,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    const periods = parsePeriods(row.periods);

    return NextResponse.json(
      {
        record: serializeAttendanceRecord({
          id: row.recordId ?? "",
          dateKey: row.dateKey ?? "",
          updatedAt: new Date(row.recordUpdatedAt ?? now),
          periods: normalizePeriods(periods),
        }),
        periodVersions: toPeriodVersions(periods),
        syncVersion: row.syncVersion,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("PATCH /api/attendance/periods/[periodId] failed:", error);
    return NextResponse.json(
      { error: "Unable to update attendance period." },
      { status: 500 }
    );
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

    const { periodId } = await params;
    if (!periodId?.trim()) {
      return NextResponse.json({ error: "Invalid period ID." }, { status: 400 });
    }

    const expectedUpdatedAt = request.nextUrl.searchParams.get("expectedUpdatedAt");
    const now = new Date();

    // One statement: lock + ownership + guard + delete + position reindex +
    // empty-record cleanup + sync bump + remaining snapshot.
    const [row] = await prisma.$queryRaw<
      Array<{
        verdict: "ok" | "not-found" | "conflict";
        remainingCount: number;
        syncVersion: number;
        dateKey: string | null;
        recordId: string | null;
        periods: string;
        currentPeriods: string;
      }>
    >(Prisma.sql`
      WITH target AS (
        SELECT
          pa."id" AS "periodId",
          pa."recordId" AS "recordId",
          pa."updatedAt" AS "periodUpdatedAt",
          ar."studentId" AS "studentId",
          ar."dateKey" AS "dateKey"
        FROM "PeriodAttendance" pa
        JOIN "AttendanceRecord" ar ON ar."id" = pa."recordId"
        WHERE pa."id" = ${periodId}
        FOR UPDATE OF pa, ar
      ),
      verdict AS (
        SELECT CASE
          WHEN NOT EXISTS (SELECT 1 FROM target) THEN 'not-found'
          WHEN (SELECT "studentId" FROM target) <> ${auth.student.id} THEN 'not-found'
          WHEN ${expectedUpdatedAt}::text IS NOT NULL
            AND (SELECT to_char("periodUpdatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)}) FROM target)
              <> ${expectedUpdatedAt}::text
            THEN 'conflict'
          ELSE 'ok'
        END AS v
      ),
      removed AS (
        DELETE FROM "PeriodAttendance"
        WHERE (SELECT v FROM verdict) = 'ok' AND "id" = ${periodId}
      ),
      remaining AS (
        SELECT
          pa."id",
          pa."subjectId",
          pa."subjectName",
          pa."status",
          pa."updatedAt",
          ROW_NUMBER() OVER (ORDER BY pa."position" ASC, pa."id" ASC)::int AS new_pos
        FROM "PeriodAttendance" pa
        WHERE pa."recordId" = (SELECT "recordId" FROM target)
          AND pa."id" <> ${periodId}
      ),
      reindexed AS (
        UPDATE "PeriodAttendance" pa
        SET "position" = r.new_pos
        FROM remaining r
        WHERE pa."id" = r."id" AND pa."position" <> r.new_pos
      ),
      counts AS (
        SELECT count(*)::int AS total FROM remaining
      ),
      dropped_record AS (
        DELETE FROM "AttendanceRecord"
        WHERE (SELECT v FROM verdict) = 'ok'
          AND "id" = (SELECT "recordId" FROM target)
          AND (SELECT total FROM counts) = 0
      ),
      touched_record AS (
        UPDATE "AttendanceRecord"
        SET "updatedAt" = ${now}
        WHERE (SELECT v FROM verdict) = 'ok'
          AND "id" = (SELECT "recordId" FROM target)
          AND (SELECT total FROM counts) > 0
      ),
      bumped AS (
        UPDATE "Student"
        SET "syncVersion" = "syncVersion" + 1
        WHERE "id" = ${auth.student.id} AND (SELECT v FROM verdict) = 'ok'
        RETURNING "syncVersion"
      ),
      current AS (
        SELECT COALESCE(
          json_agg(
            json_build_object(
              'id', p."id",
              'position', p."position",
              'subjectId', p."subjectId",
              'subjectName', p."subjectName",
              'status', p."status",
              'updatedAt', to_char(p."updatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)})
            )
            ORDER BY p."position" ASC
          ),
          '[]'::json
        )::text AS "periods"
        FROM "PeriodAttendance" p
        WHERE p."recordId" = (SELECT "recordId" FROM target)
      )
      SELECT
        (SELECT v FROM verdict) AS "verdict",
        (SELECT total FROM counts) AS "remainingCount",
        COALESCE(
          (SELECT "syncVersion" FROM bumped),
          (SELECT "syncVersion" FROM "Student" WHERE "id" = ${auth.student.id}),
          ${auth.student.syncVersion}
        )::int AS "syncVersion",
        (SELECT "dateKey" FROM target) AS "dateKey",
        (SELECT "recordId" FROM target) AS "recordId",
        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'id', r."id",
                'position', r.new_pos,
                'subjectId', r."subjectId",
                'subjectName', r."subjectName",
                'status', r."status",
                'updatedAt', to_char(r."updatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)})
              )
              ORDER BY r.new_pos ASC
            )
            FROM remaining r
          ),
          '[]'::json
        )::text AS "periods",
        (SELECT "periods" FROM current) AS "currentPeriods"
    `);

    if (!row || row.verdict === "not-found") {
      return NextResponse.json({ error: "Attendance period not found." }, { status: 404 });
    }

    if (row.verdict === "conflict") {
      const currentPeriods = parsePeriods(row.currentPeriods);
      return NextResponse.json(
        {
          error:
            "This period was updated on another device before removal. Review the latest entry.",
          code: "ATTENDANCE_CONFLICT",
          record: row.recordId
            ? serializeAttendanceRecord({
                id: row.recordId,
                dateKey: row.dateKey ?? "",
                updatedAt: now,
                periods: normalizePeriods(currentPeriods),
              })
            : null,
          periodVersions: toPeriodVersions(currentPeriods),
          syncVersion: row.syncVersion,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (row.remainingCount === 0) {
      return NextResponse.json(
        {
          deletedDateKey: row.dateKey,
          record: null,
          periodVersions: {},
          syncVersion: row.syncVersion,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const periods = parsePeriods(row.periods);

    return NextResponse.json(
      {
        deletedDateKey: null,
        record: serializeAttendanceRecord({
          id: row.recordId ?? "",
          dateKey: row.dateKey ?? "",
          updatedAt: now,
          periods: normalizePeriods(periods),
        }),
        periodVersions: toPeriodVersions(periods),
        syncVersion: row.syncVersion,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("DELETE /api/attendance/periods/[periodId] failed:", error);
    return NextResponse.json(
      { error: "Unable to delete attendance period." },
      { status: 500 }
    );
  }
}
