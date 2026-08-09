BEGIN;

SELECT pg_advisory_xact_lock(7342026080400001);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AssetCleanupOperation") THEN
    RAISE EXCEPTION 'cleanup approval binding requires reconciliation of pre-existing cleanup operations';
  END IF;
END $$;

ALTER TABLE "AssetCleanupOperation"
ADD COLUMN "candidateSetDigest" TEXT NOT NULL,
ADD COLUMN "backendRevision" TEXT NOT NULL,
ADD COLUMN "backendDeploymentEpoch" TEXT NOT NULL,
ADD COLUMN "databaseFingerprint" TEXT NOT NULL;

ALTER TABLE "AssetCleanupCandidate"
ADD COLUMN "cleanupUnitIdentity" TEXT NOT NULL;

ALTER TABLE "AssetCleanupBarrier"
ADD COLUMN "environment" TEXT,
ADD COLUMN "databaseFingerprint" TEXT,
ADD COLUMN "backendRevision" TEXT,
ADD COLUMN "backendDeploymentEpoch" TEXT,
ADD COLUMN "attestedAt" TIMESTAMP(3);

DROP TRIGGER "AssetCleanupOperation_coordination_upgrade_fence"
ON "AssetCleanupOperation";
DROP FUNCTION "reject_asset_cleanup_during_coordination_upgrade"();

COMMIT;
