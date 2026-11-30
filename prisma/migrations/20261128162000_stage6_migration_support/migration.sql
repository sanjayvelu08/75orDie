-- AlterTable
ALTER TABLE "LocalMigration" ADD COLUMN     "snapshot" JSONB,
ADD COLUMN     "summary" JSONB;

-- AlterTable
ALTER TABLE "TimetableCell" ADD COLUMN     "draftSubjectId" TEXT;

-- AlterTable
ALTER TABLE "UserPreferences" ADD COLUMN     "themeCustomized" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "TimetableCell_draftSubjectId_idx" ON "TimetableCell"("draftSubjectId");

-- AddForeignKey
ALTER TABLE "TimetableCell" ADD CONSTRAINT "TimetableCell_draftSubjectId_fkey" FOREIGN KEY ("draftSubjectId") REFERENCES "Subject"("id") ON DELETE SET NULL ON UPDATE CASCADE;
