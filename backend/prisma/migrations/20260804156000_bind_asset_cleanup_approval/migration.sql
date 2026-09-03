BEGIN;

SELECT pg_advisory_xact_lock(7342026080400001);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AssetCleanupOperation") THEN
    RAISE EXCEPTION 'cleanup approval binding requires reconciliation of pre-existing cleanup operations';
  END IF;
END $$;

ALTER TABLE "AssetCleanupOperation"
ADD COLUMN IF NOT EXISTS "candidateSetDigest" TEXT NOT NULL,
ADD COLUMN IF NOT EXISTS "backendRevision" TEXT NOT NULL,
ADD COLUMN IF NOT EXISTS "backendDeploymentEpoch" TEXT NOT NULL,
ADD COLUMN IF NOT EXISTS "databaseFingerprint" TEXT NOT NULL,
ADD COLUMN IF NOT EXISTS "approvalValidUntil" TIMESTAMP(3) NOT NULL;

ALTER TABLE "AssetCleanupCandidate"
ADD COLUMN IF NOT EXISTS "cleanupUnitIdentity" TEXT NOT NULL;

ALTER TABLE "AssetCleanupBarrier"
ADD COLUMN IF NOT EXISTS "environment" TEXT,
ADD COLUMN IF NOT EXISTS "databaseFingerprint" TEXT,
ADD COLUMN IF NOT EXISTS "backendRevision" TEXT,
ADD COLUMN IF NOT EXISTS "backendDeploymentEpoch" TEXT,
ADD COLUMN IF NOT EXISTS "attestedAt" TIMESTAMP(3);

DROP TRIGGER "AssetCleanupOperation_coordination_upgrade_fence"
ON "AssetCleanupOperation";
DROP FUNCTION "reject_asset_cleanup_during_coordination_upgrade"();

COMMIT;
