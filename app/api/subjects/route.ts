import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";

import { ISO_TIMESTAMP_SQL } from "@/lib/app-data-server";
import prisma from "@/lib/prisma-client";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import { createId } from "@/lib/utils";
import { subjectNameSchema } from "@/lib/validation/app";

function serializeSubject(subject: { id: string; name: string; createdAt: Date }) {
  return {
    id: subject.id,
    name: subject.name,
    createdAt: subject.createdAt.toISOString(),
  };
}

export async function GET() {
  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const subjects = await prisma.subject.findMany({
      where: { studentId: auth.student.id },
      orderBy: { createdAt: "asc" },
    });

    const subjectVersions: Record<string, string> = {};
    for (const s of subjects) {
      subjectVersions[s.id] = s.updatedAt.toISOString();
    }

    return NextResponse.json(
      {
        subjects: subjects.map(serializeSubject),
        subjectVersions,
        syncVersion: auth.student.syncVersion,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("GET /api/subjects failed:", error);
    return NextResponse.json({ error: "Unable to load subjects." }, { status: 500 });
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

    const parsed = subjectNameSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid subject name." },
        { status: 400 }
      );
    }

    // One statement: duplicate check + insert + sync bump. Previously this was
    // an interactive transaction (BEGIN/findFirst/create/update/COMMIT), i.e.
    // five round trips for one row.
    const [result] = await prisma.$queryRaw<
      Array<{
        duplicate: boolean;
        subject: string | null;
        subjectUpdatedAt: string | null;
        syncVersion: number;
      }>
    >(Prisma.sql`
      WITH dup AS (
        SELECT 1 AS found
        FROM "Subject"
        WHERE "studentId" = ${auth.student.id}
          AND lower("name") = lower(${parsed.data.name})
        LIMIT 1
      ),
      ins AS (
        INSERT INTO "Subject" ("id", "studentId", "name", "createdAt", "updatedAt")
        SELECT ${createId("sub")}, ${auth.student.id}, ${parsed.data.name}, now(), now()
        WHERE NOT EXISTS (SELECT 1 FROM dup)
        RETURNING "id", "name", "createdAt", "updatedAt"
      ),
      bumped AS (
        UPDATE "Student"
        SET "syncVersion" = "syncVersion" + 1
        WHERE "id" = ${auth.student.id} AND EXISTS (SELECT 1 FROM ins)
        RETURNING "syncVersion"
      )
      SELECT
        EXISTS (SELECT 1 FROM dup) AS "duplicate",
        (
          SELECT json_build_object(
            'id', i."id",
            'name', i."name",
            'createdAt', to_char(i."createdAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)})
          )::text
          FROM ins i
        ) AS "subject",
        (
          SELECT to_char(i."updatedAt" AT TIME ZONE 'UTC', ${Prisma.raw(ISO_TIMESTAMP_SQL)})
          FROM ins i
        ) AS "subjectUpdatedAt",
        COALESCE(
          (SELECT "syncVersion" FROM bumped),
          (SELECT "syncVersion" FROM "Student" WHERE "id" = ${auth.student.id}),
          ${auth.student.syncVersion}
        )::int AS "syncVersion"
    `);

    if (result?.duplicate) {
      return NextResponse.json(
        { error: "That subject already exists." },
        { status: 409 }
      );
    }

    const created = result?.subject
      ? (JSON.parse(result.subject) as { id: string; name: string; createdAt: string })
      : null;

    if (!created) {
      return NextResponse.json({ error: "Could not add that subject." }, { status: 500 });
    }

    return NextResponse.json(
      {
        subject: created,
        subjectUpdatedAt: result.subjectUpdatedAt,
        syncVersion: result.syncVersion,
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("POST /api/subjects failed:", error);
    return NextResponse.json({ error: "Could not add that subject." }, { status: 500 });
  }
}
