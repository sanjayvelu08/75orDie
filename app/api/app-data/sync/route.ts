import { NextRequest, NextResponse } from "next/server";

import { loadStudentAppDataWithSync } from "@/lib/app-data-server";
import { getAuthenticatedContext } from "@/lib/server-session";

export async function GET(request: NextRequest) {
  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const sinceParam = request.nextUrl.searchParams.get("sinceVersion");
    let sinceVersion: number | null = null;
    if (sinceParam !== null) {
      if (!/^\d+$/.test(sinceParam.trim())) {
        return NextResponse.json(
          { error: "Invalid sinceVersion query parameter." },
          { status: 400 }
        );
      }
      sinceVersion = Number(sinceParam.trim());
    }

    if (sinceVersion !== null && auth.student.syncVersion === sinceVersion) {
      return NextResponse.json(
        {
          changed: false,
          syncVersion: auth.student.syncVersion,
        },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const loaded = await loadStudentAppDataWithSync(auth.student.id);
    if (!loaded) {
      return NextResponse.json({ error: "Student profile not found." }, { status: 404 });
    }

    return NextResponse.json(
      {
        changed: true,
        syncVersion: loaded.sync.syncVersion,
        data: loaded.data,
        email: auth.user.email,
        sync: loaded.sync,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("GET /api/app-data/sync failed:", error);
    return NextResponse.json(
      { error: "Unable to synchronize application data." },
      { status: 500 }
    );
  }
}
