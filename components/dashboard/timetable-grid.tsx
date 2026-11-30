"use client";

import { ChevronDown } from "lucide-react";
import { Fragment } from "react";

import { PERIODS, WEEKDAYS, timetableKey } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { Subject, TimetableAssignments, Weekday } from "@/types";

interface TimetableGridProps {
  subjects: Subject[];
  assignments: TimetableAssignments;
  editing?: boolean;
  onAssign?: (day: Weekday, period: number, subjectId: string | null) => void;
}

export function TimetableGrid({
  subjects,
  assignments,
  editing = false,
  onAssign,
}: TimetableGridProps) {
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]));

  if (editing) {
    return (
      <div className="thin-scrollbar overflow-x-auto overscroll-x-contain">
        <div className="min-w-[720px]">
          <div className="grid grid-cols-[44px_repeat(8,minmax(84px,1fr))] gap-[4px]">
            <div aria-hidden className="sticky left-0 z-10 bg-card" />

            {PERIODS.map((period) => (
              <div
                key={period}
                className="pb-1 text-center text-[10px] font-semibold uppercase tracking-[0.09em] text-muted"
              >
                P{period}
              </div>
            ))}

            {WEEKDAYS.map((day) => (
              <Fragment key={day.id}>
                <div className="sticky left-0 z-10 flex items-center bg-card pr-1 text-[11px] font-semibold text-muted">
                  {day.short}
                </div>

                {PERIODS.map((period) => {
                  const key = timetableKey(day.id, period);
                  const subject = subjectById.get(assignments[key] ?? "");

                  return (
                    <div key={key} className="relative">
                      <select
                        value={subject ? subject.id : ""}
                        onChange={(event) =>
                          onAssign?.(day.id, period, event.target.value || null)
                        }
                        aria-label={`${day.label} period ${period}`}
                        className={cn(
                          "h-[50px] w-full min-w-0 cursor-pointer appearance-none rounded-lg border py-0 pl-1.5 pr-5 text-left text-[10.5px] font-medium leading-tight outline-none transition-colors focus-visible:border-accent",
                          subject
                            ? "border-accent/40 bg-accent/10 text-foreground"
                            : "border-border bg-elevated text-muted hover:border-accent/35"
                        )}
                      >
                        <option value="">—</option>
                        {subjects.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        aria-hidden
                        className="pointer-events-none absolute right-1 top-1/2 h-3 w-3 -translate-y-1/2 text-muted"
                      />
                    </div>
                  );
                })}
              </Fragment>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="thin-scrollbar overflow-x-auto overscroll-x-contain">
      <div className="min-w-[690px] overflow-hidden rounded-xl border border-border">
        <div className="grid grid-cols-[60px_repeat(8,minmax(82px,1fr))]">
          <div className="sticky left-0 z-10 flex items-center border-b border-border bg-card px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.09em] text-muted">
            Day
          </div>

          {PERIODS.map((period) => (
            <div
              key={period}
              className="flex items-center border-b border-l border-border bg-card px-3 py-2.5 text-[10.5px] font-medium text-muted"
            >
              P{period}
            </div>
          ))}

          {WEEKDAYS.map((day, rowIndex) => {
            const isLastRow = rowIndex === WEEKDAYS.length - 1;

            return (
              <Fragment key={day.id}>
                <div
                  className={cn(
                    "sticky left-0 z-10 flex items-center bg-card px-3 py-3 text-[11px] font-semibold text-muted",
                    !isLastRow && "border-b border-border"
                  )}
                >
                  {day.short}
                </div>

                {PERIODS.map((period) => {
                  const key = timetableKey(day.id, period);
                  const subject = subjectById.get(assignments[key] ?? "");

                  return (
                    <div
                      key={key}
                      className={cn(
                        "flex min-h-[42px] items-center border-l border-border px-3 py-3",
                        !isLastRow && "border-b"
                      )}
                    >
                      {subject ? (
                        <span
                          title={subject.name}
                          className="line-clamp-2 text-[11px] font-medium leading-[1.25] text-foreground/90"
                        >
                          {subject.name}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}
