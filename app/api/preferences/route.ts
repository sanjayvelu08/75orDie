import { NextRequest, NextResponse } from "next/server";

import { bumpStudentSyncState } from "@/lib/app-data-server";
import prisma from "@/lib/prisma-client";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import { DEFAULT_THEME, normalizeThemePreference } from "@/lib/theme";
import { preferencesUpdateSchema } from "@/lib/validation/app";

export async function GET() {
  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const prefs = await prisma.userPreferences.findUnique({
      where: { studentId: auth.student.id },
      select: { theme: true },
    });

    return NextResponse.json(
      {
        preferences: {
          theme: normalizeThemePreference(prefs?.theme, DEFAULT_THEME),
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("GET /api/preferences failed:", error);
    return NextResponse.json(
      { error: "Unable to load preferences." },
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

    const parsed = preferencesUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid theme preference." },
        { status: 400 }
      );
    }

    const outcome = await prisma.$transaction(
      async (tx) => {
        const updated = await tx.userPreferences.upsert({
          where: { studentId: auth.student.id },
          update: {
            theme: parsed.data.theme,
            themeCustomized: true,
          },
          create: {
            studentId: auth.student.id,
            theme: parsed.data.theme,
            themeCustomized: true,
          },
        });
        const bumped = await bumpStudentSyncState(tx, auth.student.id);
        return { updated, syncVersion: bumped.syncVersion };
      }
    );

    return NextResponse.json(
      {
        preferences: {
          theme: normalizeThemePreference(outcome.updated.theme, DEFAULT_THEME),
        },
        syncVersion: outcome.syncVersion,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("PATCH /api/preferences failed:", error);
    return NextResponse.json(
      { error: "Unable to save preferences." },
      { status: 500 }
    );
  }
}
