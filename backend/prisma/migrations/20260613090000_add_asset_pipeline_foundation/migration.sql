CREATE TYPE "AssetKind" AS ENUM ('MODEL', 'HDR', 'IMAGE', 'OTHER');
CREATE TYPE "AssetStatus" AS ENUM ('PENDING', 'READY', 'INVALID', 'MISSING');

CREATE TABLE "Asset" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "kind" "AssetKind" NOT NULL,
  "status" "AssetStatus" NOT NULL DEFAULT 'PENDING',
  "mimeType" TEXT,
  "sizeBytes" BIGINT,
  "checksum" TEXT,
  "metadata" JSONB,
  "validationErrors" JSONB,
  "lastValidatedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Asset_key_key" ON "Asset"("key");
CREATE INDEX "Asset_kind_idx" ON "Asset"("kind");
CREATE INDEX "Asset_status_idx" ON "Asset"("status");

ALTER TABLE "Product" ADD COLUMN "modelAssetId" TEXT;
ALTER TABLE "Environment" ADD COLUMN "hdrAssetId" TEXT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "Product" product
    INNER JOIN "Environment" environment ON environment."hdrUrl" = product."modelUrl"
  ) THEN
    RAISE EXCEPTION 'A storage key is used as both MODEL and HDR; Asset.key must have one kind';
  END IF;
END $$;

INSERT INTO "Asset" ("id", "key", "kind", "status", "updatedAt")
SELECT
  CONCAT('asset-', MD5(keys."key")),
  keys."key",
  CASE WHEN keys."usedByModel" THEN 'MODEL'::"AssetKind" ELSE 'HDR'::"AssetKind" END,
  'PENDING'::"AssetStatus",
  CURRENT_TIMESTAMP
FROM (
  SELECT
    refs."key",
    BOOL_OR(refs."kind" = 'MODEL') AS "usedByModel"
  FROM (
    SELECT "modelUrl" AS "key", 'MODEL' AS "kind" FROM "Product"
    UNION ALL
    SELECT "hdrUrl" AS "key", 'HDR' AS "kind" FROM "Environment"
  ) refs
  GROUP BY refs."key"
) keys;

UPDATE "Product"
SET "modelAssetId" = asset."id"
FROM "Asset" asset
WHERE asset."key" = "Product"."modelUrl" AND asset."kind" = 'MODEL';

UPDATE "Environment"
SET "hdrAssetId" = asset."id"
FROM "Asset" asset
WHERE asset."key" = "Environment"."hdrUrl" AND asset."kind" = 'HDR';

CREATE INDEX "Product_modelAssetId_idx" ON "Product"("modelAssetId");
CREATE INDEX "Environment_hdrAssetId_idx" ON "Environment"("hdrAssetId");

ALTER TABLE "Product"
ADD CONSTRAINT "Product_modelAssetId_fkey"
FOREIGN KEY ("modelAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Environment"
ADD CONSTRAINT "Environment_hdrAssetId_fkey"
FOREIGN KEY ("hdrAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
