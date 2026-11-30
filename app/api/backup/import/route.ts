import { NextRequest, NextResponse } from "next/server";

import { importStudentBackup } from "@/lib/backup-service";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import { backupImportRequestSchema, normalizeBackup } from "@/lib/validation/backup";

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
      return NextResponse.json({ error: "The backup file could not be read." }, { status: 400 });
    }

    const parsed = backupImportRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ??
            "The backup file is not valid and was not imported.",
        },
        { status: 400 }
      );
    }

    const normalized = normalizeBackup(parsed.data.data);
    const result = await importStudentBackup(auth.student.id, normalized);

    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("POST /api/backup/import failed:", error);
    return NextResponse.json(
      { error: "The import failed. Your existing data was left unchanged." },
      { status: 500 }
    );
  }
}
