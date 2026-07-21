CREATE TYPE "AssetPublicAvailability" AS ENUM ('UNKNOWN', 'AVAILABLE', 'UNAVAILABLE');

ALTER TABLE "Asset"
  ADD COLUMN "publicAvailability" "AssetPublicAvailability" NOT NULL DEFAULT 'UNKNOWN',
  ADD COLUMN "lastPublicVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "publicEtag" TEXT,
  ADD COLUMN "publicVerificationError" JSONB;

CREATE INDEX "Asset_publicAvailability_idx" ON "Asset"("publicAvailability");
