-- Additive Stage 8 migration for cross-device synchronization and idempotent retries

-- AlterTable
ALTER TABLE "Student" ADD COLUMN     "syncVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "profileVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "timetableVersion" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "PeriodAttendance" ADD COLUMN     "clientRequestId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "PeriodAttendance_recordId_clientRequestId_key" ON "PeriodAttendance"("recordId", "clientRequestId");
