"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo } from "react";

import { getDayState } from "@/lib/attendance";
import { formatLongDate, formatMonthYear, getMonthGrid, todayKey } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { AttendanceRecord } from "@/types";

const WEEKDAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"];

interface MonthCalendarProps {
  year: number;
  month: number;
  records: AttendanceRecord[];
  selectedDate?: string | null;
  onNavigate: (offset: number) => void;
  onSelectDate: (dateKey: string) => void;
}

export function MonthCalendar({
  year,
  month,
  records,
  selectedDate,
  onNavigate,
  onSelectDate,
}: MonthCalendarProps) {
  const today = todayKey();
  const cells = useMemo(() => getMonthGrid(year, month), [year, month]);
  const recordByDate = useMemo(
    () => new Map(records.map((record) => [record.date, record])),
    [records]
  );

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3 sm:mb-4">
        <p className="text-[22px] font-semibold leading-none tracking-tight text-foreground">
          {formatMonthYear(year, month)}
        </p>

        <div className="flex shrink-0 items-center gap-1">
          <button
            onClick={() => onNavigate(-1)}
            aria-label="Previous month"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-accent/55 text-accent transition-colors hover:bg-accent/10"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            onClick={() => onNavigate(1)}
            aria-label="Next month"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-foreground"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card px-2 pb-3 pt-4 sm:px-4 sm:pb-4">
        <div className="grid grid-cols-7 pb-2">
          {WEEKDAY_LABELS.map((label, index) => (
            <div
              key={index}
              className="text-center text-[10px] font-medium uppercase tracking-[0.08em] text-muted/80"
            >
              {label}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-y-1.5">
          {cells.map((dateKey, index) => {
            if (!dateKey) return <div key={`empty-${index}`} />;

            const record = recordByDate.get(dateKey);
            const state = getDayState(record, dateKey);
            const isToday = dateKey === today;
            const isFuture = state === "future";
            const isSelected = dateKey === selectedDate;

            return (
              <div key={dateKey} className="flex justify-center">
                <button
                  onClick={() => onSelectDate(dateKey)}
                  aria-label={`${formatLongDate(dateKey)} — ${
                    state === "complete"
                      ? "all 8 periods marked"
                      : state === "incomplete"
                        ? "incomplete attendance"
                        : state === "future"
                          ? "upcoming date"
                          : "no attendance record"
                  }`}
                  aria-pressed={isSelected}
                  className={cn(
                    "relative flex h-10 w-10 items-center justify-center rounded-full border text-[13px] font-medium tabular-nums transition-colors",
                    state === "complete" && "border-accent/40 bg-accent/[0.15] text-accent",
                    state === "incomplete" && "border-danger/60 bg-danger/[0.18] text-danger",
                    state === "empty" &&
                      "border-transparent text-foreground/90 hover:bg-elevated",
                    isFuture && "border-transparent text-muted/35 hover:bg-elevated/60",
                    isSelected &&
                      "ring-1 ring-offset-2 ring-offset-card",
                    isSelected && state === "incomplete"
                      ? "ring-danger"
                      : isSelected
                        ? "ring-accent"
                        : ""
                  )}
                >
                  {Number(dateKey.slice(-2))}
                  {isToday && !isSelected ? (
                    <span className="absolute bottom-[5px] h-1 w-1 rounded-full bg-accent" />
                  ) : null}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
