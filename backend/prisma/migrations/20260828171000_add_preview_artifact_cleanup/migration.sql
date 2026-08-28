CREATE TABLE "PreviewArtifactCleanup" (
    "id" TEXT NOT NULL,
    "sourceAssetId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "expectedChecksum" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" TEXT,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PreviewArtifactCleanup_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PreviewArtifactCleanup_sourceAssetId_key" ON "PreviewArtifactCleanup"("sourceAssetId");
CREATE UNIQUE INDEX "PreviewArtifactCleanup_objectKey_key" ON "PreviewArtifactCleanup"("objectKey");
CREATE INDEX "PreviewArtifactCleanup_nextAttemptAt_createdAt_idx" ON "PreviewArtifactCleanup"("nextAttemptAt", "createdAt");
