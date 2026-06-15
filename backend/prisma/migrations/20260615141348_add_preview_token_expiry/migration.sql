-- AlterTable
ALTER TABLE "ShowroomDraft" ADD COLUMN     "previewTokenExpiresAt" TIMESTAMP(3);

-- Backfill: give existing drafts a 7-day TTL from now
UPDATE "ShowroomDraft" SET "previewTokenExpiresAt" = NOW() + INTERVAL '7 days' WHERE "previewTokenExpiresAt" IS NULL;
