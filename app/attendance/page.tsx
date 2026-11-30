import { AttendanceView } from "@/components/attendance/attendance-view";
import { isValidDateKey, todayKey } from "@/lib/date";

interface AttendancePageProps {
  searchParams: Promise<{ date?: string | string[] }>;
}

export default async function AttendancePage({ searchParams }: AttendancePageProps) {
  const params = await searchParams;
  const requested = typeof params.date === "string" ? params.date : null;
  const date = requested && isValidDateKey(requested) ? requested : todayKey();

  return <AttendanceView initialDate={date} />;
}
