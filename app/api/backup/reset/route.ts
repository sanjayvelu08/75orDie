import { NextRequest, NextResponse } from "next/server";

import { resetStudentData } from "@/lib/backup-service";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";

export async function POST(request: NextRequest) {
  if (!verifySameOrigin(request)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const result = await resetStudentData(auth.student.id);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("POST /api/backup/reset failed:", error);
    return NextResponse.json(
      { error: "The reset failed. Your data was left unchanged." },
      { status: 500 }
    );
  }
}
