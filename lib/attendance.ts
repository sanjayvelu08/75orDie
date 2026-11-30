import type {
  AttendanceRecord,
  DayState,
  OverallAttendanceSummary,
  PeriodAttendance,
  Subject,
  SubjectAttendanceSummary,
} from "@/types";
import { MAX_PERIODS_PER_DAY } from "@/lib/constants";
import { isFutureDateKey } from "@/lib/date";

export function getMarkedPeriods(record: AttendanceRecord | undefined): number {
  if (!record) return 0;
  return record.periods.filter((period) => period.status !== null).length;
}

export function isDayComplete(record: AttendanceRecord | undefined): boolean {
  return getMarkedPeriods(record) >= MAX_PERIODS_PER_DAY;
}

export function getDayState(record: AttendanceRecord | undefined, dateKey: string): DayState {
  if (isFutureDateKey(dateKey)) return "future";
  if (!record || record.periods.length === 0) return "empty";
  return isDayComplete(record) ? "complete" : "incomplete";
}

function percentage(attended: number, total: number): number | null {
  if (total <= 0) return null;
  return (attended / total) * 100;
}

export function summarizeOverall(records: AttendanceRecord[]): OverallAttendanceSummary {
  let attended = 0;
  let absent = 0;
  let noClass = 0;

  for (const record of records) {
    for (const period of record.periods) {
      if (period.status === "present") attended += 1;
      else if (period.status === "absent") absent += 1;
      else if (period.status === "no-class") noClass += 1;
    }
  }

  const total = attended + absent;
  return { attended, absent, noClass, total, percentage: percentage(attended, total) };
}

export function summarizeBySubject(
  subjects: Subject[],
  records: AttendanceRecord[]
): SubjectAttendanceSummary[] {
  return subjects.map((subject) => {
    let attended = 0;
    let absent = 0;
    let noClass = 0;

    for (const record of records) {
      for (const period of record.periods) {
        if (period.subjectId !== subject.id) continue;
        if (period.status === "present") attended += 1;
        else if (period.status === "absent") absent += 1;
        else if (period.status === "no-class") noClass += 1;
      }
    }

    const total = attended + absent;
    return {
      subjectId: subject.id,
      subjectName: subject.name,
      attended,
      absent,
      noClass,
      total,
      percentage: percentage(attended, total),
    };
  });
}

export function findRecord(
  records: AttendanceRecord[],
  dateKey: string
): AttendanceRecord | undefined {
  return records.find((record) => record.date === dateKey);
}

export function updateRecordPeriods(
  records: AttendanceRecord[],
  dateKey: string,
  updater: (periods: PeriodAttendance[]) => PeriodAttendance[]
): AttendanceRecord[] {
  const existing = findRecord(records, dateKey);

  if (!existing) {
    const periods = updater([]);
    if (periods.length === 0) return records;
    return [
      ...records,
      {
        id: `record_${dateKey}`,
        date: dateKey,
        periods,
        updatedAt: new Date().toISOString(),
      },
    ].sort((a, b) => a.date.localeCompare(b.date));
  }

  const periods = updater(existing.periods);
  if (periods.length === 0) {
    return records.filter((record) => record.date !== dateKey);
  }

  return records.map((record) =>
    record.date === dateKey
      ? { ...record, periods, updatedAt: new Date().toISOString() }
      : record
  );
}
