-- AlterTable
ALTER TABLE "dependencies" ADD COLUMN     "uncheckedReason" TEXT;

-- AlterTable
ALTER TABLE "scans" ADD COLUMN     "manifestWarnings" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "skippedEntries" JSONB NOT NULL DEFAULT '[]';
