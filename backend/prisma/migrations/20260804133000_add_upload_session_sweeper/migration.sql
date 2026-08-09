ALTER TABLE "AssetUploadSession"
ADD COLUMN "capabilityGeneration" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "validationToken" TEXT,
ADD COLUMN "expiredAt" TIMESTAMP(3),
ADD COLUMN "cleanupHold" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "recoveryRequired" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "cleanupClaimToken" TEXT,
ADD COLUMN "cleanupClaimedAt" TIMESTAMP(3),
ADD COLUMN "stagingAbsentAt" TIMESTAMP(3),
ADD COLUMN "resurrectionCheckDueAt" TIMESTAMP(3),
ADD COLUMN "resurrectionCheckedAt" TIMESTAMP(3);

CREATE TABLE "AssetUploadCapability" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "generation" INTEGER NOT NULL,
  "issuedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetUploadCapability_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetUploadCapability_sessionId_generation_key"
ON "AssetUploadCapability"("sessionId", "generation");
CREATE UNIQUE INDEX "AssetUploadSession_cleanupClaimToken_key"
ON "AssetUploadSession"("cleanupClaimToken");
CREATE UNIQUE INDEX "AssetUploadSession_validationToken_key"
ON "AssetUploadSession"("validationToken");
CREATE INDEX "AssetUploadCapability_expiresAt_idx"
ON "AssetUploadCapability"("expiresAt");
CREATE INDEX "AssetUploadSession_status_resurrectionCheckDueAt_idx"
ON "AssetUploadSession"("status", "resurrectionCheckDueAt");

ALTER TABLE "AssetUploadCapability"
ADD CONSTRAINT "AssetUploadCapability_sessionId_fkey"
FOREIGN KEY ("sessionId") REFERENCES "AssetUploadSession"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
