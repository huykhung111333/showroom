-- Published product cards need bounded merchandising metadata independent of
-- the 3D scene snapshot. It is nullable for backwards-compatible rollout;
-- the local catalog backfill populates existing products after deployment.
ALTER TABLE "Product" ADD COLUMN "catalogMetadata" JSONB;
