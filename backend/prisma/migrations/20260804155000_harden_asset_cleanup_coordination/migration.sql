CREATE TABLE "AssetCleanupCandidate" (
  "id" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "candidateType" "AssetCleanupCandidateType" NOT NULL,
  "candidateIdentity" TEXT NOT NULL,
  "cleanupUnitIdentity" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssetCleanupCandidate_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "AssetCleanupJournalEvent"
ADD COLUMN "eventId" TEXT;

-- Existing journal rows predate caller event ids. Their primary ids are UUIDs
-- and already unique, so reuse them as stable replay ids before tightening the
-- column. This keeps an upgrade deploy valid without inventing event order.
UPDATE "AssetCleanupJournalEvent"
SET "eventId" = "id"
WHERE "eventId" IS NULL;

ALTER TABLE "AssetCleanupJournalEvent"
ALTER COLUMN "eventId" SET NOT NULL;

ALTER TABLE "AssetCleanupOperation"
ADD COLUMN "candidateSetDigest" TEXT;

CREATE TABLE "AssetCleanupBarrier" (
  "id" TEXT NOT NULL,
  "notBefore" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
  "backendRevision" TEXT,
  "attestedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssetCleanupBarrier_pkey" PRIMARY KEY ("id")
);

INSERT INTO "AssetCleanupBarrier" ("id", "notBefore", "reason")
VALUES (
  'pre-lease-capability-drain',
  CURRENT_TIMESTAMP + INTERVAL '24 hours 5 minutes',
  'Drain presigned capabilities issued before durable lease deployment'
);

CREATE UNIQUE INDEX "AssetCleanupCandidate_operationId_candidateType_candidateIdentity_key"
ON "AssetCleanupCandidate"("operationId", "candidateType", "candidateIdentity");

CREATE INDEX "AssetCleanupCandidate_candidateType_candidateIdentity_idx"
ON "AssetCleanupCandidate"("candidateType", "candidateIdentity");

CREATE UNIQUE INDEX "AssetCleanupJournalEvent_eventId_key"
ON "AssetCleanupJournalEvent"("eventId");

CREATE INDEX "AssetPresignLease_mayExpireAt_idx"
ON "AssetPresignLease"("mayExpireAt");

CREATE INDEX "AssetPresignLease_outcome_mayExpireAt_idx"
ON "AssetPresignLease"("outcome", "mayExpireAt");

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AssetCleanupOperation") THEN
    RAISE EXCEPTION 'cleanup hardening requires reconciliation of pre-existing cleanup operations';
  END IF;
  IF (SELECT COUNT(*) FROM "AssetCleanupOperation"
      WHERE "status" IN ('RUNNING', 'FAILED', 'ROLLBACK_REQUIRED')) > 1 THEN
    RAISE EXCEPTION 'cleanup hardening requires at most one active operation';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM "AssetCleanupOperation" operation
    JOIN (
      SELECT "operationId", COUNT(DISTINCT ("candidateType", "candidateIdentity")) AS candidate_count
      FROM "AssetCleanupJournalEvent"
      WHERE "eventType" = 'REGISTERED'
      GROUP BY "operationId"
    ) registered ON registered."operationId" = operation."id"
    WHERE registered.candidate_count > operation."maxCleanupUnits"
  ) THEN
    RAISE EXCEPTION 'existing cleanup journal exceeds its approved maxCleanupUnits';
  END IF;
END $$;

ALTER TABLE "AssetCleanupOperation"
ALTER COLUMN "candidateSetDigest" SET NOT NULL;

CREATE UNIQUE INDEX "AssetCleanupOperation_single_active_key"
ON "AssetCleanupOperation" ((1))
WHERE "status" IN ('RUNNING', 'FAILED', 'ROLLBACK_REQUIRED');

ALTER TABLE "AssetCleanupCandidate"
ADD CONSTRAINT "AssetCleanupCandidate_operationId_fkey"
FOREIGN KEY ("operationId") REFERENCES "AssetCleanupOperation"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
