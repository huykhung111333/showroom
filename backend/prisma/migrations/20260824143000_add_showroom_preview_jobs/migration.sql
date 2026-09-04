-- Additive, fenced capture state for an assembled Showroom cover image.
-- The manual Showroom.thumbnailAssetId relation remains the explicit override.
CREATE TYPE "ShowroomPreviewJobStatus" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED');

CREATE TABLE "ShowroomPreviewJob" (
  "id" TEXT NOT NULL,
  "showroomId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL DEFAULT 'CARD',
  "status" "ShowroomPreviewJobStatus" NOT NULL DEFAULT 'PENDING',
  "generation" INTEGER NOT NULL DEFAULT 0,
  "sourceFingerprint" TEXT NOT NULL,
  "rendererVersion" TEXT NOT NULL DEFAULT 'showroom-preview-v1',
  "configSnapshot" JSONB NOT NULL DEFAULT '{}',
  "dependencySnapshot" JSONB NOT NULL DEFAULT '[]',
  "activeAttemptToken" TEXT,
  "outputImageAssetId" TEXT,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastError" JSONB,
  "requestedBy" TEXT,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "nextRetryAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "lastHeartbeatAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "ShowroomPreviewJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ShowroomPreviewJob_showroomId_purpose_key" ON "ShowroomPreviewJob"("showroomId", "purpose");
CREATE UNIQUE INDEX "ShowroomPreviewJob_activeAttemptToken_key" ON "ShowroomPreviewJob"("activeAttemptToken");
CREATE INDEX "ShowroomPreviewJob_status_nextRetryAt_requestedAt_idx" ON "ShowroomPreviewJob"("status", "nextRetryAt", "requestedAt");
CREATE INDEX "ShowroomPreviewJob_showroomId_generation_idx" ON "ShowroomPreviewJob"("showroomId", "generation");
CREATE INDEX "ShowroomPreviewJob_outputImageAssetId_idx" ON "ShowroomPreviewJob"("outputImageAssetId");

ALTER TABLE "ShowroomPreviewJob"
  ADD CONSTRAINT "ShowroomPreviewJob_showroomId_fkey"
  FOREIGN KEY ("showroomId") REFERENCES "Showroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ShowroomPreviewJob"
  ADD CONSTRAINT "ShowroomPreviewJob_outputImageAssetId_fkey"
  FOREIGN KEY ("outputImageAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
