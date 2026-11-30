import { NextResponse } from "next/server";

import { loadStudentAppDataWithSync } from "@/lib/app-data-server";
import { getAuthenticatedContext } from "@/lib/server-session";

export async function GET() {
  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const loaded = await loadStudentAppDataWithSync(auth.student.id);
    if (!loaded) {
      return NextResponse.json({ error: "Student profile not found." }, { status: 404 });
    }

    return NextResponse.json(
      { data: loaded.data, email: auth.user.email, sync: loaded.sync },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("GET /api/app-data failed:", error);
    return NextResponse.json(
      { error: "Unable to load application data." },
      { status: 500 }
    );
  }
}
