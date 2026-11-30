import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";

import {
  bumpStudentSyncState,
  ISO_TIMESTAMP_SQL,
  serializeTimetable,
} from "@/lib/app-data-server";
import prisma from "@/lib/prisma-client";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import { createId } from "@/lib/utils";
import {
  parseValidTimetableKey,
  timetablePatchCellSchema,
  timetablePutSchema,
} from "@/lib/validation/app";

export async function GET() {
  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const student = await prisma.student.findUnique({
      where: { id: auth.student.id },
      select: {
        timetableSavedAt: true,
        timetableVersion: true,
        syncVersion: true,
        timetableCells: {
          orderBy: [{ day: "asc" }, { period: "asc" }],
          select: {
            day: true,
            period: true,
            subjectId: true,
            draftSubjectId: true,
          },
        },
      },
    });

    const timetable = serializeTimetable(
      student?.timetableCells ?? [],
      student?.timetableSavedAt ?? null
    );

    return NextResponse.json(
      {
        timetable,
        timetableVersion: student?.timetableVersion ?? auth.student.timetableVersion,
        syncVersion: student?.syncVersion ?? auth.student.syncVersion,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("GET /api/timetable failed:", error);
    return NextResponse.json(
      { error: "Unable to load timetable." },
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

    const parsed = timetablePatchCellSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid timetable cell update." },
        { status: 400 }
      );
    }

    const cellKey = parseValidTimetableKey(parsed.data.cellKey);
    if (!cellKey) {
      return NextResponse.json({ error: "Invalid timetable cell key." }, { status: 400 });
    }

    const { subjectId, expectedPreviousSubjectId, expectedTimetableVersion } =
      parsed.data;

    type CellJson = {
      day: string;
      period: number;
      subjectId: string | null;
      draftSubjectId: string | null;
    };

    // One statement: version guard + ownership check + cell write + sync bump,
    // returning the new timetable built from the pre-statement snapshot plus
    // the mutated row. Replaces an interactive transaction with six round trips.
    const [outcome] = await prisma.$queryRaw<
      Array<{
        verdict: "ok" | "conflict" | "subject-missing" | "missing-student";
        others: string;
        currentCell: string | null;
        changedRow: string | null;
        syncVersion: number;
        timetableVersion: number;
        savedAt: string | null;
      }>
    >(Prisma.sql`
      WITH cur AS (
        SELECT
          "timetableVersion",
          "syncVersion",
          CASE
            WHEN "timetableSavedAt" IS NULL THEN NULL
            ELSE to_char("timetableSavedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)})
          END AS "savedAt",
          COALESCE((
            SELECT json_agg(json_build_object(
              'day', c."day",
              'period', c."period",
              'subjectId', c."subjectId",
              'draftSubjectId', c."draftSubjectId"
            ))
            FROM "TimetableCell" c
            WHERE c."studentId" = ${auth.student.id}
              AND NOT (c."day" = ${cellKey.day} AND c."period" = ${cellKey.period})
          ), '[]'::json) AS "others"
        FROM "Student"
        WHERE "id" = ${auth.student.id}
      ),
      target AS (
        SELECT "id", "day", "period", "subjectId", "draftSubjectId"
        FROM "TimetableCell"
        WHERE "studentId" = ${auth.student.id}
          AND "day" = ${cellKey.day}
          AND "period" = ${cellKey.period}
        FOR UPDATE
      ),
      verdict AS (
        SELECT CASE
          WHEN NOT EXISTS (SELECT 1 FROM cur) THEN 'missing-student'
          WHEN ${expectedTimetableVersion ?? null}::int IS NOT NULL
            AND (SELECT "timetableVersion" FROM cur) <> ${expectedTimetableVersion ?? null}::int
            THEN 'conflict'
          WHEN ${expectedPreviousSubjectId !== undefined}::boolean
            AND COALESCE((SELECT "draftSubjectId" FROM target), '')
              <> COALESCE(${expectedPreviousSubjectId ?? null}::text, '')
            THEN 'conflict'
          WHEN ${Boolean(subjectId)}::boolean
            AND NOT EXISTS (
              SELECT 1 FROM "Subject"
              WHERE "id" = ${subjectId ?? null}::text AND "studentId" = ${auth.student.id}
            )
            THEN 'subject-missing'
          ELSE 'ok'
        END AS v
      ),
      cleared AS (
        DELETE FROM "TimetableCell"
        WHERE (SELECT v FROM verdict) = 'ok'
          AND NOT ${Boolean(subjectId)}::boolean
          AND "id" = (SELECT "id" FROM target WHERE "subjectId" IS NULL)
        RETURNING 1
      ),
      updated AS (
        UPDATE "TimetableCell"
        SET "draftSubjectId" = ${subjectId ?? null}::text, "updatedAt" = now()
        WHERE (SELECT v FROM verdict) = 'ok'
          AND NOT (NOT ${Boolean(subjectId)}::boolean AND (SELECT "subjectId" FROM target) IS NULL)
          AND "id" = (SELECT "id" FROM target)
        RETURNING json_build_object(
          'day', "day", 'period', "period",
          'subjectId', "subjectId", 'draftSubjectId', "draftSubjectId"
        ) AS row
      ),
      inserted AS (
        INSERT INTO "TimetableCell"
          ("id", "studentId", "day", "period", "subjectId", "draftSubjectId", "createdAt", "updatedAt")
        SELECT
          ${createId("cell")}, ${auth.student.id}, ${cellKey.day}, ${cellKey.period},
          NULL, ${subjectId ?? null}::text, now(), now()
        WHERE (SELECT v FROM verdict) = 'ok'
          AND ${Boolean(subjectId)}::boolean
          AND NOT EXISTS (SELECT 1 FROM target)
        RETURNING json_build_object(
          'day', "day", 'period', "period",
          'subjectId', "subjectId", 'draftSubjectId', "draftSubjectId"
        ) AS row
      ),
      bumped AS (
        UPDATE "Student"
        SET "syncVersion" = "syncVersion" + 1,
            "timetableVersion" = "timetableVersion" + 1
        WHERE "id" = ${auth.student.id} AND (SELECT v FROM verdict) = 'ok'
        RETURNING "syncVersion", "timetableVersion"
      )
      SELECT
        (SELECT v FROM verdict) AS "verdict",
        (SELECT "others"::text FROM cur) AS "others",
        (
          SELECT json_build_object(
            'day', t."day", 'period', t."period",
            'subjectId', t."subjectId", 'draftSubjectId', t."draftSubjectId"
          )::text
          FROM target t
        ) AS "currentCell",
        COALESCE(
          (SELECT "row"::text FROM updated),
          (SELECT "row"::text FROM inserted)
        ) AS "changedRow",
        COALESCE(
          (SELECT "syncVersion" FROM bumped),
          (SELECT "syncVersion" FROM cur),
          ${auth.student.syncVersion}
        )::int AS "syncVersion",
        COALESCE(
          (SELECT "timetableVersion" FROM bumped),
          (SELECT "timetableVersion" FROM cur),
          ${auth.student.timetableVersion}
        )::int AS "timetableVersion",
        (SELECT "savedAt" FROM cur) AS "savedAt"
    `);

    if (!outcome || outcome.verdict === "missing-student" || outcome.verdict === "subject-missing") {
      return NextResponse.json(
        { error: "Selected subject does not belong to this account." },
        { status: 404 }
      );
    }

    const savedAt = outcome.savedAt ? new Date(outcome.savedAt) : null;
    const baseCells = JSON.parse(outcome.others) as CellJson[];
    const changedCell = outcome.changedRow ? (JSON.parse(outcome.changedRow) as CellJson) : null;
    const currentCell = outcome.currentCell ? (JSON.parse(outcome.currentCell) as CellJson) : null;

    if (outcome.verdict === "conflict") {
      return NextResponse.json(
        {
          error:
            "This timetable slot changed on another device. Loaded the latest schedule so your edits wouldn't overwrite it.",
          code: "TIMETABLE_CONFLICT",
          timetable: serializeTimetable(
            currentCell ? [...baseCells, currentCell] : baseCells,
            savedAt
          ),
          timetableVersion: outcome.timetableVersion,
          syncVersion: outcome.syncVersion,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        timetable: serializeTimetable(
          changedCell ? [...baseCells, changedCell] : baseCells,
          savedAt
        ),
        timetableVersion: outcome.timetableVersion,
        syncVersion: outcome.syncVersion,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("PATCH /api/timetable failed:", error);
    return NextResponse.json(
      { error: "Unable to update timetable cell." },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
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

    const parsed = timetablePutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid timetable request." },
        { status: 400 }
      );
    }

    if (parsed.data.action === "save") {
      const entries: Array<{ day: string; period: number; subjectId: string }> = [];
      const referencedSubjectIds = new Set<string>();

      for (const [rawKey, subjectId] of Object.entries(parsed.data.assignments)) {
        const key = parseValidTimetableKey(rawKey);
        if (!key) {
          return NextResponse.json(
            { error: `Invalid timetable cell key: ${rawKey}` },
            { status: 400 }
          );
        }
        entries.push({ day: key.day, period: key.period, subjectId });
        referencedSubjectIds.add(subjectId);
      }

      const subjectIds = Array.from(referencedSubjectIds);
      const { expectedTimetableVersion } = parsed.data;

      // Every saved cell gets a fresh row id, matching the previous
      // delete-all + re-create behavior, but as a single statement.
      const valuesClause =
        entries.length > 0
          ? Prisma.sql`(VALUES ${Prisma.join(
              entries.map(
                (entry) =>
                  Prisma.sql`(${createId("cell")}, ${entry.day}::text, ${entry.period}::int, ${entry.subjectId}::text)`
              )
            )}) AS v(id, day, period, "subjectId")`
          : Prisma.sql`(SELECT NULL::text AS id, NULL::text AS day, NULL::int AS period, NULL::text AS "subjectId" WHERE false) AS v`;

      const ownershipCheck =
        subjectIds.length > 0
          ? Prisma.sql`WHEN (SELECT count(*) FROM "Subject" WHERE "studentId" = ${auth.student.id} AND "id" IN (${Prisma.join(subjectIds)})) <> ${subjectIds.length}::int THEN 'missing-subject'`
          : Prisma.sql``;

      const staleCellFilter =
        entries.length > 0
          ? Prisma.sql`AND ("day", "period") NOT IN (SELECT "day", "period" FROM ${valuesClause})`
          : Prisma.sql``;

      const [savedResult] = await prisma.$queryRaw<
        Array<{
          verdict: "ok" | "conflict" | "missing-subject" | "missing-student";
          syncVersion: number;
          timetableVersion: number;
          savedAt: string | null;
          currentCells: string;
          currentSavedAt: string | null;
          currentSyncVersion: number;
          currentTimetableVersion: number;
        }>
      >(Prisma.sql`
        WITH cur AS (
          SELECT
            "timetableVersion",
            "syncVersion",
            CASE
              WHEN "timetableSavedAt" IS NULL THEN NULL
              ELSE to_char("timetableSavedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)})
            END AS "savedAt",
            COALESCE((
              SELECT json_agg(json_build_object(
                'day', c."day", 'period', c."period",
                'subjectId', c."subjectId", 'draftSubjectId', c."draftSubjectId"
              ))
              FROM "TimetableCell" c
              WHERE c."studentId" = ${auth.student.id}
            ), '[]'::json) AS "cells"
          FROM "Student"
          WHERE "id" = ${auth.student.id}
        ),
        verdict AS (
          SELECT CASE
            WHEN NOT EXISTS (SELECT 1 FROM cur) THEN 'missing-student'
            WHEN ${expectedTimetableVersion ?? null}::int IS NOT NULL
              AND (SELECT "timetableVersion" FROM cur) <> ${expectedTimetableVersion ?? null}::int
              THEN 'conflict'
            ${ownershipCheck}
            ELSE 'ok'
          END AS v
        ),
        upserted AS (
          INSERT INTO "TimetableCell"
            ("id", "studentId", "day", "period", "subjectId", "draftSubjectId", "createdAt", "updatedAt")
          SELECT v.id, ${auth.student.id}, v.day, v.period, v."subjectId", v."subjectId", now(), now()
          FROM ${valuesClause}
          WHERE (SELECT vv.v FROM verdict vv) = 'ok'
          ON CONFLICT ("studentId", "day", "period") DO UPDATE
            SET "subjectId" = EXCLUDED."subjectId",
                "draftSubjectId" = EXCLUDED."draftSubjectId",
                "updatedAt" = now()
          RETURNING 1 AS ok
        ),
        cleared AS (
          DELETE FROM "TimetableCell"
          WHERE "studentId" = ${auth.student.id}
            AND (SELECT v FROM verdict) = 'ok'
            ${staleCellFilter}
        ),
        bumped AS (
          UPDATE "Student"
          SET "timetableVersion" = "timetableVersion" + 1,
              "syncVersion" = "syncVersion" + 1,
              "timetableSavedAt" = now()
          WHERE "id" = ${auth.student.id} AND (SELECT v FROM verdict) = 'ok'
          RETURNING
            "timetableVersion",
            "syncVersion",
            to_char("timetableSavedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)}) AS "savedAt"
        )
        SELECT
          (SELECT v FROM verdict) AS "verdict",
          COALESCE((SELECT "syncVersion" FROM bumped), (SELECT "syncVersion" FROM cur), ${auth.student.syncVersion})::int AS "syncVersion",
          COALESCE((SELECT "timetableVersion" FROM bumped), (SELECT "timetableVersion" FROM cur), ${auth.student.timetableVersion})::int AS "timetableVersion",
          (SELECT "savedAt" FROM bumped) AS "savedAt",
          (SELECT "cells"::text FROM cur) AS "currentCells",
          (SELECT "savedAt" FROM cur) AS "currentSavedAt",
          (SELECT "syncVersion" FROM cur)::int AS "currentSyncVersion",
          (SELECT "timetableVersion" FROM cur)::int AS "currentTimetableVersion"
      `);

      if (!savedResult || savedResult.verdict === "missing-student") {
        return NextResponse.json({ error: "Student profile not found." }, { status: 404 });
      }

      if (savedResult.verdict === "conflict") {
        return NextResponse.json(
          {
            error:
              "Your timetable was modified on another device while you were editing. Loaded the latest version so nothing is overwritten.",
            code: "TIMETABLE_CONFLICT",
            timetable: serializeTimetable(
              JSON.parse(savedResult.currentCells) as Array<{
                day: string;
                period: number;
                subjectId: string | null;
                draftSubjectId: string | null;
              }>,
              savedResult.currentSavedAt ? new Date(savedResult.currentSavedAt) : null
            ),
            timetableVersion: savedResult.currentTimetableVersion,
            syncVersion: savedResult.currentSyncVersion,
          },
          { status: 409, headers: { "Cache-Control": "no-store" } }
        );
      }

      if (savedResult.verdict === "missing-subject") {
        return NextResponse.json(
          { error: "Timetable references a subject that no longer exists." },
          { status: 400 }
        );
      }

      return NextResponse.json(
        {
          timetable: serializeTimetable(
            entries.map((e) => ({
              day: e.day,
              period: e.period,
              subjectId: e.subjectId,
              draftSubjectId: e.subjectId,
            })),
            savedResult.savedAt ? new Date(savedResult.savedAt) : null
          ),
          timetableVersion: savedResult.timetableVersion,
          syncVersion: savedResult.syncVersion,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    // Cancel edit mode: restore draft assignments to the last saved timetable
    const cancelledResult = await prisma.$transaction(
      async (tx) => {
        const student = await tx.student.findUnique({
          where: { id: auth.student.id },
          select: {
            timetableSavedAt: true,
            timetableCells: {
              where: { subjectId: { not: null } },
              orderBy: [{ day: "asc" }, { period: "asc" }],
              select: {
                day: true,
                period: true,
                subjectId: true,
              },
            },
          },
        });

        const savedCells = student?.timetableCells ?? [];

        await tx.timetableCell.deleteMany({
          where: { studentId: auth.student.id },
        });

        if (savedCells.length > 0) {
          await tx.timetableCell.createMany({
            data: savedCells.map((cell) => ({
              studentId: auth.student.id,
              day: cell.day,
              period: cell.period,
              subjectId: cell.subjectId,
              draftSubjectId: cell.subjectId,
            })),
          });
        }

        const bumped = await bumpStudentSyncState(tx, auth.student.id, {
          bumpTimetable: true,
        });

        return {
          timetable: serializeTimetable(
            savedCells.map((c) => ({
              day: c.day,
              period: c.period,
              subjectId: c.subjectId,
              draftSubjectId: c.subjectId,
            })),
            student?.timetableSavedAt ?? null
          ),
          timetableVersion: bumped.timetableVersion,
          syncVersion: bumped.syncVersion,
        };
      }
    );

    return NextResponse.json(
      {
        timetable: cancelledResult.timetable,
        timetableVersion: cancelledResult.timetableVersion,
        syncVersion: cancelledResult.syncVersion,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("PUT /api/timetable failed:", error);
    return NextResponse.json(
      { error: "Unable to save timetable." },
      { status: 500 }
    );
  }
}
