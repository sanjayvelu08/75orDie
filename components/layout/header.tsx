"use client";

import Link from "next/link";

import { LogoWordmark } from "@/components/brand/logo";
import { SyncStatusBadge } from "@/components/layout/sync-status";
import { NotificationBell } from "@/components/notifications/notification-panel";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-nav app-frame__header">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          aria-label="75orDie dashboard"
          className="rounded-lg transition-opacity hover:opacity-85"
        >
          <LogoWordmark className="text-[19px]" />
        </Link>
        <div className="flex items-center gap-2">
          <SyncStatusBadge />
          <NotificationBell />
        </div>
      </div>
    </header>
  );
}
