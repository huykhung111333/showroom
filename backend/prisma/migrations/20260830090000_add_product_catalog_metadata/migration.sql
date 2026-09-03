-- Published product cards need bounded merchandising metadata independent of
-- the 3D scene snapshot. It remains nullable for backwards-compatible rollout.
ALTER TABLE "Product" ADD COLUMN "catalogMetadata" JSONB;
