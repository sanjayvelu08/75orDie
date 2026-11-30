import { Suspense } from "react";

import { AttendanceSkeleton, AttendanceView } from "@/components/attendance/attendance-view";

/**
 * Statically rendered shell: the date comes from the URL on the client, so
 * opening this tab never waits on a server render or a database round trip.
 */
export default function AttendancePage() {
  return (
    <Suspense fallback={<AttendanceSkeleton />}>
      <AttendanceView />
    </Suspense>
  );
}
