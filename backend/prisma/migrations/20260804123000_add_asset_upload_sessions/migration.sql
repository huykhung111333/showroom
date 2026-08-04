CREATE TYPE "AssetUploadSessionStatus" AS ENUM (
  'PENDING',
  'UPLOADING',
  'VALIDATING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'EXPIRED'
);

CREATE TABLE "AssetUploadSession" (
  "id" TEXT NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "status" "AssetUploadSessionStatus" NOT NULL DEFAULT 'PENDING',
  "organizationId" TEXT,
  "createdByUserId" TEXT,
  "finalKey" TEXT NOT NULL,
  "stagingKey" TEXT NOT NULL,
  "kind" "AssetKind" NOT NULL,
  "filename" TEXT NOT NULL,
  "declaredSizeBytes" BIGINT NOT NULL,
  "declaredContentType" TEXT NOT NULL,
  "name" TEXT,
  "description" TEXT,
  "tags" JSONB,
  "assetId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "capabilityExpiresAt" TIMESTAMP(3),
  "startedValidatingAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetUploadSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetUploadSession_stagingKey_key" ON "AssetUploadSession"("stagingKey");
CREATE UNIQUE INDEX "AssetUploadSession_assetId_key" ON "AssetUploadSession"("assetId");
CREATE UNIQUE INDEX "AssetUploadSession_scopeKey_idempotencyKey_key" ON "AssetUploadSession"("scopeKey", "idempotencyKey");
CREATE INDEX "AssetUploadSession_status_expiresAt_idx" ON "AssetUploadSession"("status", "expiresAt");
CREATE INDEX "AssetUploadSession_organizationId_status_idx" ON "AssetUploadSession"("organizationId", "status");

ALTER TABLE "AssetUploadSession"
ADD CONSTRAINT "AssetUploadSession_assetId_fkey"
FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
