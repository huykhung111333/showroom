-- CreateEnum
CREATE TYPE "AssetPreviewJobStatus" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "AssetPreviewPurpose" AS ENUM ('PRIMARY_PREVIEW');

-- CreateTable
CREATE TABLE "AssetPreviewJob" (
    "id" TEXT NOT NULL,
    "sourceAssetId" TEXT NOT NULL,
    "sourceKind" "AssetKind" NOT NULL,
    "purpose" "AssetPreviewPurpose" NOT NULL DEFAULT 'PRIMARY_PREVIEW',
    "status" "AssetPreviewJobStatus" NOT NULL DEFAULT 'PENDING',
    "outputImageAssetId" TEXT,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" JSONB,
    "requestedBy" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetPreviewJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssetPreviewJob_sourceAssetId_purpose_key" ON "AssetPreviewJob"("sourceAssetId", "purpose");

-- CreateIndex
CREATE INDEX "AssetPreviewJob_status_requestedAt_idx" ON "AssetPreviewJob"("status", "requestedAt");

-- CreateIndex
CREATE INDEX "AssetPreviewJob_outputImageAssetId_idx" ON "AssetPreviewJob"("outputImageAssetId");

-- AddForeignKey
ALTER TABLE "AssetPreviewJob" ADD CONSTRAINT "AssetPreviewJob_sourceAssetId_fkey" FOREIGN KEY ("sourceAssetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetPreviewJob" ADD CONSTRAINT "AssetPreviewJob_outputImageAssetId_fkey" FOREIGN KEY ("outputImageAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
