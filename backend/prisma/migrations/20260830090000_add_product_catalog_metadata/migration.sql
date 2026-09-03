-- Published product cards need bounded merchandising metadata independent of
-- the 3D scene snapshot. It remains nullable for backwards-compatible rollout.
-- A production hotfix may already have added this nullable field before the
-- migration was committed. Keep the declarative migration safe in either
-- order while Prisma records the canonical migration history.
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "catalogMetadata" JSONB;
