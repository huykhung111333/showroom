CREATE TYPE "AssetValidationRunStatus" AS ENUM ('PENDING', 'RUNNING', 'COMPLETED');

CREATE TYPE "AssetValidationResultStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED');

CREATE TABLE "AssetValidationRun" (
    "id" TEXT NOT NULL,
    "status" "AssetValidationRunStatus" NOT NULL DEFAULT 'PENDING',
    "snapshotAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "total" INTEGER NOT NULL,
    "createdByUserId" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AssetValidationRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetValidationResult" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "status" "AssetValidationResultStatus" NOT NULL DEFAULT 'PENDING',
    "errorCode" TEXT,
    "claimToken" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AssetValidationResult_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssetValidationRun_status_createdAt_idx" ON "AssetValidationRun"("status", "createdAt");
CREATE UNIQUE INDEX "AssetValidationResult_runId_assetId_key" ON "AssetValidationResult"("runId", "assetId");
CREATE UNIQUE INDEX "AssetValidationResult_claimToken_key" ON "AssetValidationResult"("claimToken");
CREATE INDEX "AssetValidationResult_runId_status_assetId_idx" ON "AssetValidationResult"("runId", "status", "assetId");
CREATE INDEX "AssetValidationResult_assetId_idx" ON "AssetValidationResult"("assetId");

ALTER TABLE "AssetValidationResult"
ADD CONSTRAINT "AssetValidationResult_runId_fkey"
FOREIGN KEY ("runId") REFERENCES "AssetValidationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Asset" ADD COLUMN "validationGeneration" INTEGER NOT NULL DEFAULT 0;
