-- CreateEnum
CREATE TYPE "AssetQualityTier" AS ENUM ('BALANCED', 'CONSTRAINED');

-- CreateEnum
CREATE TYPE "AssetDerivativeJobStatus" AS ENUM ('PENDING', 'PROCESSING', 'READY', 'FAILED');

-- AlterTable
ALTER TABLE "Asset"
ADD COLUMN "contentSha256" TEXT,
ADD COLUMN "derivativeJobId" TEXT;

-- CreateTable
CREATE TABLE "AssetDerivativeJob" (
    "id" TEXT NOT NULL,
    "sourceAssetId" TEXT NOT NULL,
    "selectedOutputModelAssetId" TEXT,
    "tier" "AssetQualityTier" NOT NULL,
    "recipeVersion" INTEGER NOT NULL,
    "sourceFingerprint" TEXT NOT NULL,
    "status" "AssetDerivativeJobStatus" NOT NULL DEFAULT 'PENDING',
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "claimToken" TEXT,
    "leaseExpiresAt" TIMESTAMP(3),
    "lastHeartbeatAt" TIMESTAMP(3),
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" JSONB,
    "requestedBy" TEXT,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssetDerivativeJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssetDerivativeJob_selectedOutputModelAssetId_key" ON "AssetDerivativeJob"("selectedOutputModelAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "AssetDerivativeJob_claimToken_key" ON "AssetDerivativeJob"("claimToken");

-- CreateIndex
CREATE UNIQUE INDEX "AssetDerivativeJob_sourceAssetId_tier_recipeVersion_sourceFingerprint_key"
ON "AssetDerivativeJob"("sourceAssetId", "tier", "recipeVersion", "sourceFingerprint");

-- CreateIndex
CREATE INDEX "AssetDerivativeJob_status_nextAttemptAt_requestedAt_idx"
ON "AssetDerivativeJob"("status", "nextAttemptAt", "requestedAt");

-- CreateIndex
CREATE INDEX "AssetDerivativeJob_sourceAssetId_tier_status_idx"
ON "AssetDerivativeJob"("sourceAssetId", "tier", "status");

-- CreateIndex
CREATE INDEX "Asset_derivativeJobId_idx" ON "Asset"("derivativeJobId");

-- AddForeignKey
ALTER TABLE "AssetDerivativeJob"
ADD CONSTRAINT "AssetDerivativeJob_sourceAssetId_fkey"
FOREIGN KEY ("sourceAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetDerivativeJob"
ADD CONSTRAINT "AssetDerivativeJob_selectedOutputModelAssetId_fkey"
FOREIGN KEY ("selectedOutputModelAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset"
ADD CONSTRAINT "Asset_derivativeJobId_fkey"
FOREIGN KEY ("derivativeJobId") REFERENCES "AssetDerivativeJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
