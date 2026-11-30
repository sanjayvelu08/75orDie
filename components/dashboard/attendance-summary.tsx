"use client";

import { BookOpen, CalendarDays, CalendarX, ClipboardCheck } from "lucide-react";

import { Card } from "@/components/ui/card";
import { summarizeBySubject, summarizeOverall } from "@/lib/attendance";
import {
  calculateRecoveryClasses,
  calculateSafeBunks,
  getAttendanceColor,
  getAttendanceStatusLabel,
  getAttendanceTone,
} from "@/lib/attendance-metrics";
import type { AttendanceRecord, Subject } from "@/types";

interface AttendanceSummaryProps {
  subjects: Subject[];
  records: AttendanceRecord[];
}

const RING_RADIUS = 50;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function clampPercentageValue(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
}

/** Percentage ring only: the number sits inside, the stats sit beside it. */
function OverallRing({ percentage }: { percentage: number | null }) {
  const value = clampPercentageValue(percentage ?? 0);
  const dash = (RING_CIRCUMFERENCE * value) / 100;
  const color = getAttendanceColor(percentage);

  return (
    <div className="relative flex h-[118px] w-[118px] shrink-0 items-center justify-center">
      <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full -rotate-90">
        <circle
          cx="60"
          cy="60"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="9"
          className="stroke-elevated"
        />
        <circle
          cx="60"
          cy="60"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${RING_CIRCUMFERENCE}`}
          style={{ stroke: color }}
          className="transition-[stroke-dasharray,stroke] duration-500"
        />
      </svg>

      <p
        className="text-[27px] font-semibold leading-none tracking-tight tabular-nums"
        style={{ color }}
      >
        {percentage === null ? "—" : `${Math.round(value)}%`}
      </p>
    </div>
  );
}

export function AttendanceSummary({ subjects, records }: AttendanceSummaryProps) {
  const overall = summarizeOverall(records);
  const subjectSummaries = summarizeBySubject(subjects, records);
  const overallTone = getAttendanceTone(overall.percentage);
  const overallStatus =
    overallTone === "none" ? null : getAttendanceStatusLabel(overall.percentage);

  const stats = [
    {
      label: "Total Classes",
      value: overall.total,
      icon: CalendarDays,
      iconClassName: "text-accent",
    },
    {
      label: "Attended",
      value: overall.attended,
      icon: ClipboardCheck,
      iconClassName: "text-accent",
    },
    {
      label: "Absent",
      value: overall.absent,
      icon: CalendarX,
      iconClassName: "text-danger",
    },
  ];

  return (
    <section aria-labelledby="attendance-summary-heading">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <h2
          id="attendance-summary-heading"
          className="text-[15px] font-semibold tracking-tight text-foreground"
        >
          Attendance Summary
        </h2>

        {overallStatus ? (
          <p
            className="shrink-0 text-[12px] font-medium leading-tight"
            style={{ color: getAttendanceColor(overall.percentage) }}
          >
            {overallStatus}
          </p>
        ) : null}
      </div>

      <Card className="px-4 py-5 sm:px-5">
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-5">
          <OverallRing percentage={overall.percentage} />

          <div className="hidden w-px self-stretch bg-border sm:block" />

          <div className="w-full flex-1 space-y-2">
            {stats.map((stat) => {
              const Icon = stat.icon;

              return (
                <div
                  key={stat.label}
                  className="flex items-center gap-3 rounded-xl border border-border bg-elevated/60 px-3.5 py-2.5"
                >
                  <Icon className={`h-5 w-5 shrink-0 ${stat.iconClassName}`} strokeWidth={2} />
                  <p className="truncate text-[13px] text-foreground">{stat.label}</p>
                  <p className="ml-auto text-[18px] font-semibold leading-none tabular-nums text-foreground">
                    {stat.value}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      {subjects.length > 0 ? (
        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
          {subjectSummaries.map((summary) => {
            const color = getAttendanceColor(summary.percentage);
            const tone = getAttendanceTone(summary.percentage);
            const safeBunks = calculateSafeBunks(summary.attended, summary.total);
            const recoveryClasses = calculateRecoveryClasses(summary.attended, summary.total);
            const showSafe = tone === "healthy";
            const showRecovery =
              (tone === "warning" || tone === "critical") && recoveryClasses > 0;

            return (
              <div
                key={summary.subjectId}
                className="rounded-xl border border-border bg-card px-3.5 py-2.5"
              >
                <div className="flex items-center gap-2.5">
                  <BookOpen className="h-4 w-4 shrink-0 text-accent" strokeWidth={2} />
                  <p className="truncate text-[13px] font-semibold tracking-tight text-foreground">
                    {summary.subjectName}
                  </p>
                  <p
                    className="ml-auto shrink-0 text-[13px] font-semibold tabular-nums"
                    style={{ color }}
                  >
                    {summary.percentage === null ? "—" : `${Math.round(summary.percentage)}%`}
                  </p>
                </div>

                <div
                  className="mt-2 h-1 w-full overflow-hidden rounded-full bg-elevated"
                  role="progressbar"
                  aria-valuenow={Math.round(clampPercentageValue(summary.percentage ?? 0))}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${summary.subjectName} attendance`}
                >
                  <div
                    className="h-full rounded-full transition-[width,background-color] duration-300"
                    style={{
                      width: `${clampPercentageValue(summary.percentage ?? 0)}%`,
                      backgroundColor: color,
                    }}
                  />
                </div>

                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <p className="truncate text-[11px] leading-tight text-muted">
                    Attended {summary.attended} · Total {summary.total}
                  </p>

                  {showSafe ? (
                    <p className="shrink-0 text-[11px] leading-tight text-muted">Safe {safeBunks}</p>
                  ) : null}

                  {showRecovery ? (
                    <p
                      className="shrink-0 text-[11px] font-medium leading-tight"
                      style={{ color }}
                    >
                      Need {recoveryClasses} classes
                    </p>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
