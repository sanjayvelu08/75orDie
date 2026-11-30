import type {
  AttendanceRecord,
  DayState,
  OverallAttendanceSummary,
  PeriodAttendance,
  Subject,
  SubjectAttendanceSummary,
} from "@/types";
import { summarizeStatuses } from "@/lib/attendance-metrics";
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

/**
 * Overall attendance = total attended / total conducted (weighted by classes),
 * never an average of subject percentages.
 */
export function summarizeOverall(records: AttendanceRecord[]): OverallAttendanceSummary {
  return summarizeStatuses(
    records.flatMap((record) => record.periods.map((period) => period.status))
  );
}

export function summarizeBySubject(
  subjects: Subject[],
  records: AttendanceRecord[]
): SubjectAttendanceSummary[] {
  return subjects.map((subject) => {
    const counts = summarizeStatuses(
      records.flatMap((record) =>
        record.periods
          .filter((period) => period.subjectId === subject.id)
          .map((period) => period.status)
      )
    );

    return {
      subjectId: subject.id,
      subjectName: subject.name,
      ...counts,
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
