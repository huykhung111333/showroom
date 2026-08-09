CREATE TABLE "AssetCleanupCandidate" (
  "id" TEXT NOT NULL,
  "operationId" TEXT NOT NULL,
  "candidateType" "AssetCleanupCandidateType" NOT NULL,
  "candidateIdentity" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssetCleanupCandidate_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "AssetCleanupJournalEvent"
ADD COLUMN "eventId" TEXT NOT NULL;

CREATE TABLE "AssetCleanupBarrier" (
  "id" TEXT NOT NULL,
  "notBefore" TIMESTAMP(3) NOT NULL,
  "reason" TEXT NOT NULL,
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

CREATE UNIQUE INDEX "AssetCleanupOperation_single_active_key"
ON "AssetCleanupOperation" ((1))
WHERE "status" IN ('RUNNING', 'FAILED', 'ROLLBACK_REQUIRED');

ALTER TABLE "AssetCleanupCandidate"
ADD CONSTRAINT "AssetCleanupCandidate_operationId_fkey"
FOREIGN KEY ("operationId") REFERENCES "AssetCleanupOperation"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
