"use client";

import { CalendarDays } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ChangeSubjectDialog } from "@/components/attendance/change-subject-dialog";
import { PeriodCard } from "@/components/attendance/period-card";
import { useToast } from "@/components/ui/toast";
import { useApp } from "@/hooks/use-app";
import { findRecord } from "@/lib/attendance";
import { MAX_PERIODS_PER_DAY } from "@/lib/constants";
import { isValidDateKey, parseDateKey, todayKey } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { PeriodAttendance, Subject } from "@/types";

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

/**
 * Shell shown while the client resolves the selected date. Also used as the
 * Suspense fallback so the prerendered HTML is never blank.
 */
export function AttendanceSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4" aria-busy="true">
      <div className="h-10 w-48 animate-pulse rounded-xl bg-elevated" />
      <div className="h-8 w-full max-w-sm animate-pulse rounded-lg bg-elevated" />
      <div className="space-y-2">
        <div className="h-24 animate-pulse rounded-2xl bg-card" />
        <div className="h-24 animate-pulse rounded-2xl bg-card" />
      </div>
    </div>
  );
}

export function AttendanceView() {
  const {
    subjects,
    records,
    addPeriod,
    setPeriodStatus,
    deletePeriod,
    changePeriodSubject,
    savingPeriodIds,
  } = useApp();
  const { toast } = useToast();
  const router = useRouter();
  const searchParams = useSearchParams();

  const requestedDate = searchParams.get("date");
  const urlDate = requestedDate && isValidDateKey(requestedDate) ? requestedDate : null;

  const [dateKey, setDateKey] = useState<string | null>(null);
  const [changeTarget, setChangeTarget] = useState<PeriodAttendance | null>(null);

  // Resolved after mount so the static shell never mismatches between the
  // server's timezone and the device's, and the tab opens without a fetch.
  useEffect(() => {
    setDateKey(urlDate ?? todayKey());
  }, [urlDate]);

  if (!dateKey) {
    return <AttendanceSkeleton />;
  }

  const record = findRecord(records, dateKey);
  const periods = record?.periods ?? [];
  const isFull = periods.length >= MAX_PERIODS_PER_DAY;

  const formattedDate = dateFormatter.format(parseDateKey(dateKey));

  const changeDate = (value: string) => {
    if (!isValidDateKey(value)) return;
    setDateKey(value);
    router.replace(`/attendance?date=${value}`, { scroll: false });
  };

  const handleAddPeriod = (subject: Subject) => {
    if (isFull) {
      toast("All 8 periods are already added for this day.", "info");
      return;
    }
    const added = addPeriod(dateKey, subject.id);
    if (!added) {
      toast("All 8 periods are already added for this day.", "info");
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <section className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent">
              Daily Attendance
            </p>
            <p className="mt-1.5 truncate text-[19px] font-semibold tracking-tight text-foreground sm:text-xl">
              {formattedDate}
            </p>
          </div>

          <label
            className="relative flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-muted transition-colors hover:border-accent/40 hover:text-accent"
            title="Change date"
          >
            <CalendarDays className="h-[18px] w-[18px]" strokeWidth={1.9} />
            <input
              type="date"
              value={dateKey}
              onChange={(event) => changeDate(event.target.value)}
              aria-label="Select attendance date"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
        </div>

        {subjects.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {subjects.map((subject) => (
              <button
                key={subject.id}
                onClick={() => handleAddPeriod(subject)}
                disabled={isFull}
                className={cn(
                  "inline-flex h-8 max-w-full items-center rounded-md border px-3 text-[12.5px] font-medium transition-colors",
                  isFull
                    ? "cursor-not-allowed border-border bg-card text-muted opacity-40"
                    : "border-border bg-elevated text-foreground hover:border-accent/50 hover:text-accent"
                )}
              >
                <span className="truncate">{subject.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[12.5px] text-muted">
            Add subjects from the timetable to start marking attendance.
          </p>
        )}

        <p className="text-[11px] leading-relaxed text-muted">
          Mentor periods are marked <span className="font-medium text-foreground">No class</span> and
          are excluded from every attendance calculation.
        </p>
      </section>

      {periods.length > 0 ? (
        <div className="space-y-2">
          {periods.map((period) => (
            <PeriodCard
              key={period.id}
              period={period}
              saving={savingPeriodIds.has(period.id)}
              onStatusChange={(status) => setPeriodStatus(dateKey, period.id, status)}
              onDelete={() => deletePeriod(dateKey, period.id)}
              onChangeSubject={() => setChangeTarget(period)}
            />
          ))}
        </div>
      ) : null}

      <ChangeSubjectDialog
        open={changeTarget !== null}
        subjects={subjects}
        currentSubjectId={changeTarget?.subjectId ?? null}
        onClose={() => setChangeTarget(null)}
        onSelect={(subjectId) => {
          if (!changeTarget) return;
          changePeriodSubject(dateKey, changeTarget.id, subjectId);
        }}
      />
    </div>
  );
}
