"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { MonthCalendar } from "@/components/calendar/month-calendar";
import { useApp } from "@/hooks/use-app";
import { findRecord } from "@/lib/attendance";
import { formatLongDate, getMonthGrid, parseDateKey, todayKey } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { AttendanceStatus } from "@/types";

const STATUS_STYLES: Record<AttendanceStatus, string> = {
  present: "bg-accent/15 text-accent",
  absent: "bg-danger/15 text-danger",
  "no-class": "bg-elevated text-muted",
};

const STATUS_LABELS: Record<AttendanceStatus, string> = {
  present: "Present",
  absent: "Absent",
  "no-class": "No class",
};

const selectedDateFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function CalendarView() {
  const { records } = useApp();
  const [selectedDate, setSelectedDate] = useState(() => todayKey());
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const navigate = (offset: number) => {
    setCursor(({ year, month }) => {
      const next = new Date(year, month + offset, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const selectDate = (dateKey: string) => {
    setSelectedDate(dateKey);
    const date = parseDateKey(dateKey);
    setCursor({ year: date.getFullYear(), month: date.getMonth() });
  };

  const record = findRecord(records, selectedDate);
  const periods = record?.periods ?? [];
  const monthCells = getMonthGrid(cursor.year, cursor.month);
  const selectedInMonth = monthCells.includes(selectedDate);

  return (
    <div className="mx-auto w-full max-w-xl sm:max-w-xl space-y-5">
      <section aria-labelledby="attendance-history-heading">
        <p
          id="attendance-history-heading"
          className="mb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-accent"
        >
          Attendance History
        </p>

        <MonthCalendar
          year={cursor.year}
          month={cursor.month}
          records={records}
          selectedDate={selectedInMonth ? selectedDate : null}
          onNavigate={navigate}
          onSelectDate={selectDate}
        />
      </section>

      <section className="space-y-2.5" aria-labelledby="selected-date-heading">
        <div className="flex items-center justify-between gap-3">
          <p
            id="selected-date-heading"
            className="text-[10px] font-semibold uppercase tracking-[0.16em] text-accent"
          >
            Selected Date
          </p>

          <Link
            href={`/attendance?date=${selectedDate}`}
            aria-label={`Edit attendance for ${formatLongDate(selectedDate)}`}
            className="inline-flex shrink-0 items-center gap-1.5 text-[12.5px] font-medium text-accent transition-opacity hover:opacity-80"
          >
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </Link>
        </div>

        <p className="text-[16px] font-semibold tracking-tight text-foreground">
          {selectedDateFormatter.format(parseDateKey(selectedDate))}
        </p>

        {periods.length > 0 ? (
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {periods.map((period) => (
              <li
                key={period.id}
                className="flex items-center justify-between gap-3 px-3 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-elevated text-[10px] font-semibold tabular-nums text-muted">
                    {period.position}
                  </span>
                  <span className="truncate text-[13px] font-medium text-foreground">
                    {period.subjectName}
                  </span>
                </div>

                <span
                  className={cn(
                    "shrink-0 rounded-md px-2 py-1 text-[10.5px] font-semibold",
                    period.status
                      ? STATUS_STYLES[period.status]
                      : "bg-elevated text-muted/70"
                  )}
                >
                  {period.status ? STATUS_LABELS[period.status] : "Unmarked"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-[12.5px] text-muted">
            No attendance has been recorded for this date.
          </p>
        )}
      </section>
    </div>
  );
}
