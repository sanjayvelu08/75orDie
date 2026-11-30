import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";

import { bumpStudentSyncState, serializeNotification } from "@/lib/app-data-server";
import prisma from "@/lib/prisma-client";
import { verifySameOrigin } from "@/lib/request-security";
import { getAuthenticatedContext } from "@/lib/server-session";
import { notificationCreateSchema } from "@/lib/validation/app";

export async function GET() {
  try {
    const auth = await getAuthenticatedContext();
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const notifications = await prisma.notification.findMany({
      where: { studentId: auth.student.id },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(
      { notifications: notifications.map(serializeNotification) },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("GET /api/notifications failed:", error);
    return NextResponse.json(
      { error: "Unable to load notifications." },
      { status: 500 }
    );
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

    const parsed = notificationCreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid notification payload." },
        { status: 400 }
      );
    }

    const dateKey = parsed.data.dateKey ?? null;

    if (dateKey) {
      const existing = await prisma.notification.findUnique({
        where: {
          studentId_dateKey: {
            studentId: auth.student.id,
            dateKey,
          },
        },
      });
      if (existing) {
        return NextResponse.json(
          { notification: serializeNotification(existing), created: false },
          { headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    try {
      const outcome = await prisma.$transaction(
        async (tx) => {
          const created = await tx.notification.create({
            data: {
              studentId: auth.student.id,
              kind: parsed.data.kind,
              title: parsed.data.title,
              message: parsed.data.message,
              dateKey,
              read: false,
            },
          });
          const bumped = await bumpStudentSyncState(tx, auth.student.id);
          return { created, syncVersion: bumped.syncVersion };
        }
      );

      return NextResponse.json(
        {
          notification: serializeNotification(outcome.created),
          created: true,
          syncVersion: outcome.syncVersion,
        },
        { status: 201, headers: { "Cache-Control": "no-store" } }
      );
    } catch (err) {
      if (
        dateKey &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002"
      ) {
        const existing = await prisma.notification.findUnique({
          where: {
            studentId_dateKey: {
              studentId: auth.student.id,
              dateKey,
            },
          },
        });
        if (existing) {
          return NextResponse.json(
            {
              notification: serializeNotification(existing),
              created: false,
              syncVersion: auth.student.syncVersion,
            },
            { headers: { "Cache-Control": "no-store" } }
          );
        }
      }
      throw err;
    }
  } catch (error) {
    console.error("POST /api/notifications failed:", error);
    return NextResponse.json(
      { error: "Unable to save notification." },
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

    const outcome = await prisma.$transaction(
      async (tx) => {
        const result = await tx.notification.updateMany({
          where: {
            studentId: auth.student.id,
            read: false,
          },
          data: {
            read: true,
          },
        });

        let syncVersion = auth.student.syncVersion;
        if (result.count > 0) {
          const bumped = await bumpStudentSyncState(tx, auth.student.id);
          syncVersion = bumped.syncVersion;
        }
        return { updatedCount: result.count, syncVersion };
      }
    );

    return NextResponse.json(
      outcome,
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("PATCH /api/notifications failed:", error);
    return NextResponse.json(
      { error: "Unable to mark notifications as read." },
      { status: 500 }
    );
  }
}
