import { NextRequest, NextResponse } from "next/server";

import { previewLocalMigration } from "@/lib/migration-service";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import { normalizeLocalPayload, rawLocalAppDataSchema } from "@/lib/validation/migration";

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

    const parsed = rawLocalAppDataSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Local data format is invalid." },
        { status: 400 }
      );
    }

    const normalized = normalizeLocalPayload(parsed.data);
    const preview = await previewLocalMigration(auth.student.id, normalized);

    return NextResponse.json(preview, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("POST /api/migration/local/preview failed:", error);
    return NextResponse.json(
      { error: "Unable to inspect migration state." },
      { status: 500 }
    );
  }
}
