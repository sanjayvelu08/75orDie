"use client";

import { Check, ChevronsUpDown, Loader2, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";

import { cn, ordinal } from "@/lib/utils";
import type { AttendanceStatus, PeriodAttendance } from "@/types";

const STATUS_OPTIONS: {
  value: AttendanceStatus;
  label: string;
  activeClass: string;
}[] = [
  {
    value: "present",
    label: "Present",
    activeClass: "border-accent/40 bg-accent/15 text-accent",
  },
  {
    value: "absent",
    label: "Absent",
    activeClass: "border-danger/40 bg-danger/15 text-danger",
  },
  {
    value: "no-class",
    label: "No class",
    activeClass: "border-muted/40 bg-muted/15 text-foreground",
  },
];

interface PeriodCardProps {
  period: PeriodAttendance;
  onStatusChange: (status: AttendanceStatus) => void;
  onDelete: () => void;
  onChangeSubject?: () => void;
  /** A save for this period is in flight. */
  saving?: boolean;
}

export function PeriodCard({
  period,
  onStatusChange,
  onDelete,
  onChangeSubject,
  saving = false,
}: PeriodCardProps) {
  const [editing, setEditing] = useState(false);
  const locked = period.status !== null && !editing;
  const disabled = locked || saving;

  return (
    <div
      className="rounded-2xl border border-border bg-card px-3.5 py-3"
      aria-busy={saving}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
            {ordinal(period.position)} Period
          </p>

          {onChangeSubject ? (
            <button
              onClick={onChangeSubject}
              disabled={saving}
              aria-label={`Change subject for ${ordinal(period.position)} period`}
              className="mt-0.5 flex max-w-full items-center gap-1 rounded text-left text-[15px] font-semibold leading-snug text-foreground transition-colors hover:text-accent disabled:opacity-60"
            >
              <span className="truncate">{period.subjectName}</span>
              <ChevronsUpDown className="h-3 w-3 shrink-0 text-muted" />
            </button>
          ) : (
            <p className="mt-0.5 truncate text-[15px] font-semibold leading-snug text-foreground">
              {period.subjectName}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {saving ? (
            <span
              className="flex h-9 items-center gap-1 px-1.5 text-[11px] font-medium text-accent sm:h-8"
              aria-live="polite"
            >
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
              Saving
            </span>
          ) : null}

          {period.status !== null && !saving ? (
            <button
              onClick={() => setEditing((value) => !value)}
              aria-label={editing ? "Finish editing status" : "Edit status"}
              className={cn(
                "flex h-9 items-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors sm:h-8",
                editing
                  ? "bg-accent/10 text-accent"
                  : "text-muted hover:bg-elevated hover:text-foreground"
              )}
            >
              <Pencil className="h-3 w-3" />
              {editing ? "Editing" : "Edit"}
            </button>
          ) : null}

          <button
            onClick={onDelete}
            disabled={saving}
            aria-label={`Delete ${ordinal(period.position)} period`}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-danger/10 hover:text-danger disabled:opacity-40 sm:h-8 sm:w-8"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-3 gap-1.5">
        {STATUS_OPTIONS.map((option) => {
          const selected = period.status === option.value;

          return (
            <button
              key={option.value}
              onClick={() => {
                if (disabled) return;
                onStatusChange(option.value);
                setEditing(false);
              }}
              disabled={disabled}
              aria-pressed={selected}
              className={cn(
                "flex h-11 items-center justify-center gap-1 rounded-lg border text-[12px] font-medium transition-colors sm:h-9",
                selected ? option.activeClass : "border-border bg-elevated text-muted",
                disabled && !selected && "opacity-40",
                !disabled && !selected && "hover:border-accent/40 hover:text-foreground"
              )}
            >
              {selected && locked ? <Check className="h-3 w-3" strokeWidth={2.6} /> : null}
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
