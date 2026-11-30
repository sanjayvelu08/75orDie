import { NextResponse } from "next/server";

import { exportStudentBackup } from "@/lib/backup-service";
import { getAuthenticatedContext } from "@/lib/server-session";

export async function GET() {
  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const backup = await exportStudentBackup(auth.student.id);
    if (!backup) {
      return NextResponse.json({ error: "Student profile not found." }, { status: 404 });
    }

    const fileName = `75ordie-backup-${backup.exportedAt.slice(0, 10)}.json`;

    return new NextResponse(JSON.stringify(backup, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/backup/export failed:", error);
    return NextResponse.json({ error: "Unable to create a backup right now." }, { status: 500 });
  }
}
