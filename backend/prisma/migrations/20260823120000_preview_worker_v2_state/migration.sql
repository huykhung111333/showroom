-- Preview Worker V2 is additive.  The pg-boss schema is installed by the
-- reviewed `npm run preview:queue:migrate` deploy step, never on app startup.
CREATE TYPE "AssetPreviewMode" AS ENUM ('AUTO', 'MANUAL');

ALTER TABLE "AssetPreviewJob"
  ADD COLUMN "mode" "AssetPreviewMode" NOT NULL DEFAULT 'AUTO',
  ADD COLUMN "generation" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "sourceFingerprint" TEXT,
  ADD COLUMN "rendererVersion" TEXT NOT NULL DEFAULT 'preview-v1',
  ADD COLUMN "activeAttemptToken" TEXT,
  ADD COLUMN "nextRetryAt" TIMESTAMP(3),
  ADD COLUMN "lastHeartbeatAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "AssetPreviewJob_activeAttemptToken_key"
  ON "AssetPreviewJob"("activeAttemptToken");

CREATE INDEX "AssetPreviewJob_status_nextRetryAt_requestedAt_idx"
  ON "AssetPreviewJob"("status", "nextRetryAt", "requestedAt");

CREATE INDEX "AssetPreviewJob_sourceAssetId_mode_generation_idx"
  ON "AssetPreviewJob"("sourceAssetId", "mode", "generation");
