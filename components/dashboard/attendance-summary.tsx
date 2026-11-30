"use client";

import { BookOpen, CalendarDays, CheckCircle2, XCircle } from "lucide-react";
import type { CSSProperties } from "react";

import { Card } from "@/components/ui/card";
import { useApp } from "@/hooks/use-app";
import { summarizeBySubject, summarizeOverall } from "@/lib/attendance";
import {
  ATTENDANCE_WARNING_COLORS,
  calculateRecoveryClasses,
  calculateSafeBunks,
  getAttendanceColor,
  getAttendanceStatusLabel,
  getAttendanceTextColor,
  getAttendanceTone,
  type AttendanceTone,
} from "@/lib/attendance-metrics";
import { cn } from "@/lib/utils";
import type { AttendanceRecord, Subject } from "@/types";

interface AttendanceSummaryProps {
  subjects: Subject[];
  records: AttendanceRecord[];
}

const RING_RADIUS = 50;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** Chips carry the status word; critical uses a solid dark-red plate with light text. */
const STATUS_CHIP_STYLES: Record<Exclude<AttendanceTone, "none">, CSSProperties> = {
  healthy: {
    color: "var(--accent)",
    borderColor: "var(--accent)",
    backgroundColor: "color-mix(in srgb, var(--accent) 12%, transparent)",
  },
  warning: {
    color: ATTENDANCE_WARNING_COLORS.light,
    borderColor: ATTENDANCE_WARNING_COLORS.light,
    backgroundColor: `color-mix(in srgb, ${ATTENDANCE_WARNING_COLORS.light} 14%, transparent)`,
  },
  critical: {
    color: "#FEF2F2",
    borderColor: ATTENDANCE_WARNING_COLORS.dark,
    backgroundColor: ATTENDANCE_WARNING_COLORS.dark,
  },
};

function clampPercentageValue(value: number): number {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
}

function StatusChip({
  percentage,
  className,
}: {
  percentage: number | null;
  className?: string;
}) {
  const tone = getAttendanceTone(percentage);
  if (tone === "none") return null;

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border px-1.5 py-px text-[10px] font-semibold uppercase tracking-[0.06em]",
        className
      )}
      style={STATUS_CHIP_STYLES[tone]}
    >
      {getAttendanceStatusLabel(percentage)}
    </span>
  );
}

function OverallRing({ percentage }: { percentage: number | null }) {
  const value = clampPercentageValue(percentage ?? 0);
  const dash = (RING_CIRCUMFERENCE * value) / 100;
  const fillColor = getAttendanceColor(percentage);
  const textColor = getAttendanceTextColor(percentage);

  return (
    <div className="flex shrink-0 flex-col items-center">
      <div className="relative flex h-[118px] w-[118px] items-center justify-center">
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
            style={{ stroke: fillColor }}
            className="transition-[stroke-dasharray,stroke] duration-500"
          />
        </svg>

        <p
          className="text-[27px] font-semibold leading-none tracking-tight tabular-nums"
          style={{ color: textColor }}
        >
          {percentage === null ? "—" : `${Math.round(value)}%`}
        </p>
      </div>

      <p className="mt-2.5 text-center text-[12.5px] leading-[1.15] text-muted">
        Overall
        <br />
        Attendance
      </p>

      <StatusChip percentage={percentage} className="mt-1.5" />
    </div>
  );
}

export function AttendanceSummary({ subjects, records }: AttendanceSummaryProps) {
  const overall = summarizeOverall(records);
  const subjectSummaries = summarizeBySubject(subjects, records);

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
      icon: CheckCircle2,
      iconClassName: "text-accent",
    },
    {
      label: "Absent",
      value: overall.absent,
      icon: XCircle,
      iconClassName: "text-danger",
    },
  ];

  return (
    <section aria-labelledby="attendance-summary-heading">
      <h2
        id="attendance-summary-heading"
        className="mb-2.5 text-[15px] font-semibold tracking-tight text-foreground"
      >
        Attendance Summary
      </h2>

      <Card className="relative overflow-hidden px-4 py-5 sm:px-5">
        <div className="relative flex flex-col items-center gap-4 sm:flex-row sm:gap-5">
          <OverallRing percentage={overall.percentage} />

          <div className="hidden w-px self-stretch bg-border sm:block" />

          <div className="w-full flex-1 space-y-2">
            {stats.map((stat) => {
              const Icon = stat.icon;

              return (
                <div
                  key={stat.label}
                  className="flex items-center gap-3 rounded-xl border border-border bg-elevated/50 px-3.5 py-2.5"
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

        <p className="relative mt-4 border-t border-border pt-3 text-[11px] leading-relaxed text-muted">
          Eligibility is assessed course by course: 75% and above is safe, 65–74.99% is at
          risk and below 65% is critical. Overall attendance is informational only.
        </p>
      </Card>

      {subjects.length > 0 ? (
        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
          {subjectSummaries.map((summary) => {
            const fillColor = getAttendanceColor(summary.percentage);
            const textColor = getAttendanceTextColor(summary.percentage);
            const tone = getAttendanceTone(summary.percentage);
            const safeBunks = calculateSafeBunks(summary.attended, summary.total);
            const recoveryClasses = calculateRecoveryClasses(summary.attended, summary.total);
            const showRecovery = tone === "warning" || tone === "critical";
            const showStatusRow = tone !== "none" || recoveryClasses > 0;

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
                    style={{ color: textColor }}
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
                      backgroundColor: fillColor,
                    }}
                  />
                </div>

                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <p className="truncate text-[11px] leading-tight text-muted">
                    Attended {summary.attended} · Total {summary.total}
                  </p>
                  <span
                    className="shrink-0 rounded-md border px-1.5 py-px text-[10.5px] font-semibold tabular-nums"
                    style={{
                      color: textColor,
                      borderColor: textColor,
                      backgroundColor: `color-mix(in srgb, ${textColor} 14%, transparent)`,
                    }}
                  >
                    Safe {safeBunks}
                  </span>
                </div>

                {showStatusRow ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <StatusChip percentage={summary.percentage} />
                    {showRecovery && recoveryClasses > 0 ? (
                      <span
                        className="text-[10.5px] font-medium leading-tight"
                        style={{ color: textColor }}
                      >
                        Need {recoveryClasses} classes
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
