"use client";

import { Download, RotateCcw, Upload, type LucideIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useApp } from "@/hooks/use-app";
import { backupFileName, parseBackup } from "@/lib/backup";
import type { AppData } from "@/types";

type BusyAction = "export" | "import" | "reset" | null;

function BackupBlock({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action: ReactNode;
}) {
  return (
    <Card className="flex items-center justify-between gap-3 p-4">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{title}</p>
          <p className="mt-0.5 truncate text-[11.5px] text-muted">{description}</p>
        </div>
      </div>
      {action}
    </Card>
  );
}

function fileNameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const match = /filename="?([^";]+)"?/i.exec(header);
  return match?.[1] ?? null;
}

export function DataBackup() {
  const { importData, resetData } = useApp();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [pendingImport, setPendingImport] = useState<{
    data: AppData;
    fileName: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleExport = async () => {
    if (busy) return;
    setBusy("export");
    setImportError(null);
    try {
      const response = await fetch("/api/backup/export", { cache: "no-store" });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "The backup could not be created.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        fileNameFromDisposition(response.headers.get("Content-Disposition")) ?? backupFileName();
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast("Backup downloaded");
    } catch (error) {
      toast(
        error instanceof Error ? error.message : "The backup could not be created.",
        "error"
      );
    } finally {
      setBusy(null);
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      const parsed = parseBackup(text);
      setPendingImport({ data: parsed, fileName: file.name });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "That backup could not be read.";
      setImportError(message);
      toast(message, "error");
    }
  };

  const runImport = async () => {
    if (!pendingImport || busy) return;
    const backup = pendingImport;
    setPendingImport(null);
    setBusy("import");
    setImportError(null);
    try {
      const result = await importData(backup.data);
      if (result.ok) {
        toast("Backup imported");
      } else {
        const message = result.error ?? "The backup could not be imported.";
        setImportError(message);
        toast(message, "error");
      }
    } finally {
      setBusy(null);
    }
  };

  const runReset = async () => {
    if (busy) return;
    setBusy("reset");
    setResetError(null);
    try {
      const result = await resetData();
      if (result.ok) {
        setConfirmReset(false);
        setResetConfirmText("");
        toast("Application data reset", "info");
      } else {
        setResetError(result.error ?? "Your data could not be reset.");
      }
    } finally {
      setBusy(null);
    }
  };

  const pendingPeriods = pendingImport
    ? pendingImport.data.attendance.reduce((sum, record) => sum + record.periods.length, 0)
    : 0;
  const pendingCells = pendingImport
    ? Object.keys(pendingImport.data.timetable.saved ?? pendingImport.data.timetable.assignments)
        .length
    : 0;
  const resetConfirmed = resetConfirmText.trim().toUpperCase() === "RESET";

  return (
    <div className="space-y-3">
      <BackupBlock
        icon={Download}
        title="Export Data"
        description="Download a JSON backup"
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={handleExport}
            disabled={busy !== null}
            aria-busy={busy === "export"}
          >
            {busy === "export" ? "Exporting…" : "Export"}
          </Button>
        }
      />

      <BackupBlock
        icon={Upload}
        title="Import Data"
        description={busy === "import" ? "Restoring backup…" : "Restore from a backup file"}
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy !== null}
            aria-busy={busy === "import"}
          >
            {busy === "import" ? "Importing…" : "Import"}
          </Button>
        }
      />

      {importError ? (
        <p role="alert" className="px-1 text-[11.5px] leading-relaxed text-danger">
          {importError}
        </p>
      ) : null}

      <BackupBlock
        icon={RotateCcw}
        title="Reset Data"
        description="Delete all saved data"
        action={
          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              setResetError(null);
              setResetConfirmText("");
              setConfirmReset(true);
            }}
            disabled={busy !== null}
            aria-busy={busy === "reset"}
          >
            {busy === "reset" ? "Resetting…" : "Reset"}
          </Button>
        }
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          await handleFile(file);
        }}
      />

      <ConfirmDialog
        open={pendingImport !== null}
        title="Replace current data?"
        message={
          pendingImport
            ? `${pendingImport.fileName} contains ${pendingImport.data.subjects.length} subjects, ${pendingCells} timetable slots and ${pendingImport.data.attendance.length} attendance days (${pendingPeriods} periods)${pendingImport.data.student?.name ? ` for ${pendingImport.data.student.name}` : ""}. Importing replaces the data saved to your account. This can't be undone.`
            : ""
        }
        confirmLabel="Replace data"
        tone="danger"
        onClose={() => setPendingImport(null)}
        onConfirm={() => {
          void runImport();
        }}
      />

      <Modal
        open={confirmReset}
        onClose={() => {
          if (busy === "reset") return;
          setConfirmReset(false);
        }}
        title="Reset application data?"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setConfirmReset(false)}
              disabled={busy === "reset"}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              onClick={runReset}
              disabled={!resetConfirmed || busy === "reset"}
              aria-busy={busy === "reset"}
            >
              {busy === "reset" ? "Resetting…" : "Reset everything"}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-muted">
            This permanently removes your profile, subjects, timetable and attendance history from
            your account. Your login and password are kept, and other accounts are not affected.
            This can&apos;t be undone.
          </p>
          <p className="text-[11.5px] leading-relaxed text-muted">
            Download an export first if you may want this data back.
          </p>
          <div className="space-y-1.5">
            <label
              htmlFor="reset-confirmation"
              className="block text-[11.5px] font-medium text-foreground"
            >
              Type RESET to confirm
            </label>
            <Input
              id="reset-confirmation"
              aria-label="Type RESET to confirm"
              value={resetConfirmText}
              onChange={(event) => setResetConfirmText(event.target.value)}
              placeholder="RESET"
              autoComplete="off"
              spellCheck={false}
              className="h-10"
              disabled={busy === "reset"}
            />
          </div>
          {resetError ? (
            <p role="alert" className="text-[11.5px] leading-relaxed text-danger">
              {resetError}
            </p>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
