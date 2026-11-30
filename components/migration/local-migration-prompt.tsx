"use client";

import { AlertTriangle, CheckCircle2, CloudUpload } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useApp } from "@/hooks/use-app";
import { useAuth } from "@/lib/auth-hooks";
import { DEFAULT_THEME } from "@/lib/theme";
import type {
  CloudDataSummary,
  ConflictStrategy,
  MigrationConflict,
  MigrationCounts,
  MigrationPreviewResult,
} from "@/lib/migration-service";
import {
  loadRawAppDataString,
  savePreMigrationSnapshot,
} from "@/lib/storage";
import type { LocalDataSummary } from "@/lib/validation/migration";
import { cn, pluralize } from "@/lib/utils";
import type { AppData } from "@/types";

type PromptStage = "closed" | "confirm" | "conflict" | "migrating" | "success" | "error";

const DISMISS_PREFIX = "75ordie.migration-dismissed:";

export function LocalMigrationPrompt() {
  const { status: authStatus, user } = useAuth();
  const { refreshAppData } = useApp();
  const { toast } = useToast();

  const [stage, setStage] = useState<PromptStage>("closed");
  const [rawPayload, setRawPayload] = useState<string | null>(null);
  const [parsedPayload, setParsedPayload] = useState<AppData | null>(null);
  const [localSummary, setLocalSummary] = useState<LocalDataSummary | null>(null);
  const [cloudSummary, setCloudSummary] = useState<CloudDataSummary | null>(null);
  const [conflicts, setConflicts] = useState<MigrationConflict[]>([]);
  const [strategy, setStrategy] = useState<ConflictStrategy>("keep-cloud");
  const [migratedCounts, setMigratedCounts] = useState<MigrationCounts | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus !== "authenticated" || !user?.id) {
      setStage("closed");
      return;
    }

    const userId = user.id;
    let cancelled = false;

    const inspectLocal = async () => {
      try {
        if (window.sessionStorage.getItem(`${DISMISS_PREFIX}${userId}`) === "1") {
          return;
        }
      } catch {
        // ignore sessionStorage availability issues
      }

      const raw = loadRawAppDataString();
      if (!raw) return;

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return;
      }

      try {
        const res = await fetch("/api/migration/local/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(parsed),
        });
        if (!res.ok || cancelled) return;

        const preview = (await res.json()) as MigrationPreviewResult;
        if (cancelled || !preview.hasLocalData || preview.alreadyMigrated) {
          return;
        }

        setRawPayload(raw);
        setParsedPayload(parsed as AppData);
        setLocalSummary(preview.localSummary);
        setCloudSummary(preview.cloudSummary);
        setConflicts(preview.conflicts);
        setStage(preview.conflicts.length > 0 ? "conflict" : "confirm");
      } catch {
        // Silent on passive detection failure; never blocks normal app usage.
      }
    };

    void inspectLocal();
    return () => {
      cancelled = true;
    };
  }, [authStatus, user?.id]);

  const dismissForSession = useCallback(() => {
    if (user?.id) {
      try {
        window.sessionStorage.setItem(`${DISMISS_PREFIX}${user.id}`, "1");
      } catch {
        // ignore
      }
    }
    setStage("closed");
  }, [user?.id]);

  const runMigration = useCallback(
    async (withConflictConfirmation: boolean) => {
      if (!parsedPayload || !rawPayload) return;

      // Capture a recoverable snapshot before sending anything to the server;
      // never modify or clear the original LocalStorage key.
      savePreMigrationSnapshot(rawPayload, parsedPayload);

      setStage("migrating");
      setErrorMessage(null);

      try {
        const res = await fetch("/api/migration/local", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            payload: parsedPayload,
            conflictStrategy: withConflictConfirmation ? strategy : undefined,
            confirmConflicts: withConflictConfirmation,
          }),
        });

        const payload = (await res.json()) as {
          status?: string;
          error?: string;
          conflicts?: MigrationConflict[];
          cloudSummary?: CloudDataSummary;
          localSummary?: LocalDataSummary;
          migrated?: MigrationCounts;
        };

        if (res.status === 409 && payload.conflicts) {
          setConflicts(payload.conflicts);
          if (payload.cloudSummary) setCloudSummary(payload.cloudSummary);
          if (payload.localSummary) setLocalSummary(payload.localSummary);
          setStage("conflict");
          return;
        }

        if (!res.ok) {
          setErrorMessage(
            payload.error ?? "Migration failed. Your local browser data is intact."
          );
          setStage("error");
          return;
        }

        if (payload.migrated) {
          setMigratedCounts(payload.migrated);
        }
        await refreshAppData();
        setStage("success");
        toast("Local data migrated to cloud");
      } catch {
        setErrorMessage(
          "Network error during migration. Your local data was preserved and you can safely retry."
        );
        setStage("error");
      }
    },
    [parsedPayload, rawPayload, strategy, refreshAppData, toast]
  );

  if (stage === "closed" || !localSummary) {
    return null;
  }

  const totalTimetableSlots = Math.max(
    localSummary.savedTimetableCellsCount,
    localSummary.draftTimetableCellsCount
  );

  const summaryItems = [
    localSummary.hasProfile
      ? `Profile: ${[localSummary.studentName, localSummary.studentDepartment].filter(Boolean).join(" · ")}`
      : null,
    localSummary.subjectsCount > 0
      ? `${localSummary.subjectsCount} ${pluralize(localSummary.subjectsCount, "subject")}`
      : null,
    totalTimetableSlots > 0
      ? `${totalTimetableSlots} timetable ${pluralize(totalTimetableSlots, "slot")}`
      : null,
    localSummary.attendanceDaysCount > 0
      ? `${localSummary.attendanceDaysCount} attendance ${pluralize(localSummary.attendanceDaysCount, "day")} (${localSummary.periodsCount} ${pluralize(localSummary.periodsCount, "period")})`
      : null,
    localSummary.notificationsCount > 0
      ? `${localSummary.notificationsCount} ${pluralize(localSummary.notificationsCount, "notification")}`
      : null,
    localSummary.theme !== DEFAULT_THEME
      ? `Theme preference: ${localSummary.theme}`
      : null,
  ].filter((item): item is string => Boolean(item));

  const title =
    stage === "conflict"
      ? "Cloud data already exists"
      : stage === "success"
        ? "Migration complete"
        : stage === "error"
          ? "Migration failed"
          : "Migrate local data to cloud";

  return (
    <Modal
      open={true}
      onClose={stage === "migrating" ? () => {} : dismissForSession}
      title={title}
      footer={
        stage === "confirm" ? (
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={dismissForSession}>
              Not now
            </Button>
            <Button className="flex-1" onClick={() => void runMigration(false)}>
              Migrate data
            </Button>
          </div>
        ) : stage === "conflict" ? (
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={dismissForSession}>
              Cancel
            </Button>
            <Button className="flex-1" onClick={() => void runMigration(true)}>
              Confirm & migrate
            </Button>
          </div>
        ) : stage === "error" ? (
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={dismissForSession}>
              Close
            </Button>
            <Button
              className="flex-1"
              onClick={() => void runMigration(conflicts.length > 0)}
            >
              Retry
            </Button>
          </div>
        ) : stage === "success" ? (
          <Button className="w-full" onClick={() => setStage("closed")}>
            Done
          </Button>
        ) : null
      }
    >
      {stage === "confirm" ? (
        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
              <CloudUpload className="h-[18px] w-[18px]" />
            </span>
            <p className="text-xs leading-relaxed text-muted">
              Existing 75orDie data was found on this browser. Migrating associates a copy
              with your account in Neon PostgreSQL.
            </p>
          </div>

          <ul className="space-y-1.5 rounded-xl border border-border bg-elevated px-3.5 py-3 text-xs text-foreground">
            {summaryItems.map((item) => (
              <li key={item} className="flex items-center gap-2">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <p className="text-[11.5px] text-muted">
            Your original LocalStorage copy will be preserved untouched after migration.
          </p>
        </div>
      ) : null}

      {stage === "conflict" ? (
        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-danger/10 text-danger">
              <AlertTriangle className="h-[18px] w-[18px]" />
            </span>
            <p className="text-xs leading-relaxed text-muted">
              Your cloud account already contains saved records that overlap with this
              device. Choose how to handle conflicts before migrating.
            </p>
          </div>

          <ul className="space-y-1.5 rounded-xl border border-danger/25 bg-danger/5 px-3.5 py-2.5 text-xs text-foreground">
            {conflicts.map((conflict) => (
              <li key={`${conflict.area}-${conflict.message}`}>{conflict.message}</li>
            ))}
          </ul>

          {cloudSummary ? (
            <p className="text-[11px] text-muted">
              Cloud currently holds {cloudSummary.subjectsCount} subjects and{" "}
              {cloudSummary.attendanceDaysCount} attendance days.
            </p>
          ) : null}

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setStrategy("keep-cloud")}
              className={cn(
                "w-full rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors",
                strategy === "keep-cloud"
                  ? "border-accent/50 bg-accent/10 text-foreground"
                  : "border-border bg-elevated text-muted hover:text-foreground"
              )}
            >
              <p className="font-semibold text-foreground">
                Merge safely (keep existing cloud data)
              </p>
              <p className="mt-0.5 text-[11px] text-muted">
                Adds only non-conflicting local subjects, dates, and notifications.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setStrategy("prefer-local")}
              className={cn(
                "w-full rounded-xl border px-3.5 py-2.5 text-left text-xs transition-colors",
                strategy === "prefer-local"
                  ? "border-accent/50 bg-accent/10 text-foreground"
                  : "border-border bg-elevated text-muted hover:text-foreground"
              )}
            >
              <p className="font-semibold text-foreground">
                Replace conflicting cloud entries with local data
              </p>
              <p className="mt-0.5 text-[11px] text-muted">
                Updates conflicting cloud fields using your local device copy.
              </p>
            </button>
          </div>
        </div>
      ) : null}

      {stage === "migrating" ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <span className="h-1.5 w-12 animate-pulse rounded-full bg-accent" />
          <p className="text-sm font-medium text-foreground">Migrating your data...</p>
          <p className="text-xs text-muted">
            Saving a local backup snapshot and writing records inside a transaction.
          </p>
        </div>
      ) : null}

      {stage === "success" && migratedCounts ? (
        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-success/10 text-success">
              <CheckCircle2 className="h-[18px] w-[18px]" />
            </span>
            <p className="text-xs leading-relaxed text-muted">
              Your local data has been safely migrated to Neon PostgreSQL. Your original
              LocalStorage copy remains preserved.
            </p>
          </div>

          <ul className="space-y-1 rounded-xl border border-border bg-elevated px-3.5 py-3 text-xs text-foreground">
            <li>Subjects created: {migratedCounts.subjectsCreated}</li>
            <li>Timetable cells synced: {migratedCounts.timetableCellsUpserted}</li>
            <li>
              Attendance days migrated:{" "}
              {migratedCounts.attendanceDaysCreated + migratedCounts.attendanceDaysUpdated} (
              {migratedCounts.periodsCreated} periods)
            </li>
            <li>Notifications migrated: {migratedCounts.notificationsCreated}</li>
          </ul>
        </div>
      ) : null}

      {stage === "error" ? (
        <div className="space-y-2">
          <p className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-3 text-xs leading-relaxed text-danger">
            {errorMessage ?? "Unable to migrate local data."}
          </p>
          <p className="text-[11.5px] text-muted">
            Your original LocalStorage records were not modified or cleared.
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
