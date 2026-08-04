CREATE TYPE "AssetCleanupOperationStatus" AS ENUM (
  'PLANNED',
  'RUNNING',
  'FAILED',
  'ROLLBACK_REQUIRED',
  'COMPLETED',
  'ROLLED_BACK'
);

CREATE TYPE "AssetCleanupCandidateType" AS ENUM (
  'ASSET_ROW',
  'FINAL_OBJECT',
  'STAGING_OBJECT'
);

CREATE TYPE "AssetCleanupJournalEventType" AS ENUM (
  'REGISTERED',
  'PRECONDITIONS_VERIFIED',
  'QUARANTINE_VERIFIED',
  'STORAGE_DELETE_VERIFIED',
  'DATABASE_DELETE_VERIFIED',
  'FAILED',
  'RESUME_REQUESTED',
  'COMPLETED'
);

CREATE TABLE "AssetCleanupOperation" (
  "id" TEXT NOT NULL,
  "manifestId" TEXT NOT NULL,
  "manifestDigest" TEXT NOT NULL,
  "inventoryDigest" TEXT NOT NULL,
  "targetEnvironment" TEXT NOT NULL,
  "executionMode" TEXT NOT NULL,
  "maxCleanupUnits" INTEGER NOT NULL,
  "approverIdentity" TEXT NOT NULL,
  "executorIdentity" TEXT NOT NULL,
  "executableDigest" TEXT NOT NULL,
  "status" "AssetCleanupOperationStatus" NOT NULL DEFAULT 'PLANNED',
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetCleanupOperation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AssetCleanupJournalEvent" (
  "id" TEXT NOT NULL,
  "sequence" BIGSERIAL NOT NULL,
  "operationId" TEXT NOT NULL,
  "candidateType" "AssetCleanupCandidateType" NOT NULL,
  "candidateIdentity" TEXT NOT NULL,
  "eventType" "AssetCleanupJournalEventType" NOT NULL,
  "evidenceDigest" TEXT,
  "errorCode" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssetCleanupJournalEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AssetCleanupOperation_manifestId_key"
ON "AssetCleanupOperation"("manifestId");
CREATE INDEX "AssetCleanupOperation_status_createdAt_idx"
ON "AssetCleanupOperation"("status", "createdAt");
CREATE UNIQUE INDEX "AssetCleanupJournalEvent_sequence_key"
ON "AssetCleanupJournalEvent"("sequence");
CREATE INDEX "AssetCleanupJournalEvent_operationId_candidateType_candidateIdentity_sequence_idx"
ON "AssetCleanupJournalEvent"("operationId", "candidateType", "candidateIdentity", "sequence");

ALTER TABLE "AssetCleanupJournalEvent"
ADD CONSTRAINT "AssetCleanupJournalEvent_operationId_fkey"
FOREIGN KEY ("operationId") REFERENCES "AssetCleanupOperation"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
