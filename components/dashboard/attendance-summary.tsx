"use client";

import { BookOpen, CalendarDays, CheckCircle2, XCircle } from "lucide-react";

import { SpiderWeb } from "@/components/brand/spider-web";
import { Card } from "@/components/ui/card";
import { useApp } from "@/hooks/use-app";
import { summarizeBySubject, summarizeOverall } from "@/lib/attendance";
import { formatPercentage } from "@/lib/utils";
import type { AttendanceRecord, Subject } from "@/types";

interface AttendanceSummaryProps {
  subjects: Subject[];
  records: AttendanceRecord[];
}

const RING_RADIUS = 50;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function clampPercentage(value: number): number {
  return Math.min(100, Math.max(0, value));
}

function ProgressBar({ value, className }: { value: number; className?: string }) {
  const width = clampPercentage(value);

  return (
    <div
      className={`h-1 w-[calc(100%-14px)] overflow-hidden rounded-full bg-elevated ${className ?? ""}`}
      role="progressbar"
      aria-valuenow={Math.round(width)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-accent transition-[width] duration-300"
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

function OverallRing({ percentage }: { percentage: number }) {
  const value = clampPercentage(percentage);
  const dash = (RING_CIRCUMFERENCE * value) / 100;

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
            className="stroke-accent transition-[stroke-dasharray] duration-500"
          />
        </svg>

        <p className="text-[27px] font-semibold leading-none tracking-tight tabular-nums text-accent">
          {Math.round(value)}%
        </p>
      </div>

      <p className="mt-2.5 text-center text-[12.5px] leading-[1.15] text-muted">
        Overall
        <br />
        Attendance
      </p>
    </div>
  );
}

export function AttendanceSummary({ subjects, records }: AttendanceSummaryProps) {
  const { preferences } = useApp();
  const overall = summarizeOverall(records);
  const subjectSummaries = summarizeBySubject(subjects, records);
  const overallPercentage = Math.round(overall.percentage ?? 0);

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
        {preferences.theme === "spiderman" ? (
          <SpiderWeb
            className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 text-accent"
            style={{ opacity: 0.06 }}
          />
        ) : null}

        <div className="relative flex flex-col items-center gap-4 sm:flex-row sm:gap-5">
          <OverallRing percentage={overallPercentage} />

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
      </Card>

      {subjects.length > 0 ? (
        <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
          {subjectSummaries.map((summary) => (
            <div
              key={summary.subjectId}
              className="rounded-xl border border-border bg-card px-3.5 py-2.5"
            >
              <div className="flex items-center gap-2.5">
                <BookOpen className="h-4 w-4 shrink-0 text-accent" strokeWidth={2} />
                <p className="truncate text-[13px] font-semibold tracking-tight text-foreground">
                  {summary.subjectName}
                </p>
                <p className="ml-auto shrink-0 text-[13px] font-semibold tabular-nums text-accent">
                  {formatPercentage(summary.percentage)}
                </p>
              </div>

              <ProgressBar value={summary.percentage ?? 0} className="mt-2" />

              <p className="mt-1.5 text-[11px] leading-tight text-muted">
                Attended {summary.attended} · Total {summary.total}
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
