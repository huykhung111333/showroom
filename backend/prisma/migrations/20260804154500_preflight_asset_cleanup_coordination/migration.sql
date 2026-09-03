-- This migration is intentionally ordered before the historical coordination
-- migration. It makes that migration fail cleanly on databases that acquired
-- journal state before the hardening release.
BEGIN;

SELECT pg_advisory_xact_lock(7342026080400001);
LOCK TABLE "AssetCleanupOperation" IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "AssetCleanupOperation") THEN
    RAISE EXCEPTION 'cleanup hardening requires reconciliation of pre-existing cleanup operations';
  END IF;
END $$;

CREATE FUNCTION "reject_asset_cleanup_during_coordination_upgrade"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'cleanup registration is fenced during coordination upgrade';
END;
$$;

CREATE TRIGGER "AssetCleanupOperation_coordination_upgrade_fence"
BEFORE INSERT ON "AssetCleanupOperation"
FOR EACH ROW
EXECUTE FUNCTION "reject_asset_cleanup_during_coordination_upgrade"();

COMMIT;
