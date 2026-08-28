-- Composition is part of a preview artifact's immutable identity. Existing
-- V2 jobs remain readable but are deliberately re-enqueued for V3 instead of
-- being claimed by a renderer with a different output policy.
ALTER TABLE "AssetPreviewJob"
  ADD COLUMN "renderProfile" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "renderFingerprint" TEXT;

CREATE INDEX "AssetPreviewJob_renderFingerprint_idx"
  ON "AssetPreviewJob"("renderFingerprint");
