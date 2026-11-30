"use client";

import { AlertTriangle, RefreshCw, WifiOff, X } from "lucide-react";

import { useApp } from "@/hooks/use-app";

export function SyncStatusBadge() {
  const { connectionStatus, pendingMutations } = useApp();

  if (pendingMutations > 0) {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-[11px] font-medium text-muted"
      >
        <RefreshCw className="h-3 w-3 shrink-0 animate-spin" strokeWidth={2} />
        <span>Saving…</span>
      </span>
    );
  }

  if (connectionStatus === "offline") {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-danger/35 bg-card px-2.5 text-[11px] font-medium text-danger"
      >
        <WifiOff className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
        <span>Offline</span>
      </span>
    );
  }

  if (connectionStatus === "reconnecting") {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-[11px] font-medium text-muted"
      >
        <RefreshCw className="h-3 w-3 shrink-0 animate-spin" strokeWidth={2} />
        <span>Reconnecting</span>
      </span>
    );
  }

  return null;
}

export function SyncConflictBanner() {
  const { syncConflict, clearSyncConflict } = useApp();

  if (!syncConflict) return null;

  return (
    <div
      role="alert"
      className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-danger/35 bg-card px-3.5 py-2.5 text-xs text-foreground"
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" strokeWidth={1.9} />
        <p className="leading-relaxed text-foreground">{syncConflict.message}</p>
      </div>
      <button
        type="button"
        onClick={clearSyncConflict}
        aria-label="Dismiss conflict notice"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-elevated hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
