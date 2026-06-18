-- Add visual editor fields to Product
ALTER TABLE "Product" ADD COLUMN "slug" TEXT;
ALTER TABLE "Product" ADD COLUMN "thumbnailAssetId" TEXT;
ALTER TABLE "Product" ADD COLUMN "environmentConfig" JSONB;
ALTER TABLE "Product" ADD COLUMN "floorConfig" JSONB;
ALTER TABLE "Product" ADD COLUMN "lightingConfig" JSONB;
ALTER TABLE "Product" ADD COLUMN "cameraConfig" JSONB;
ALTER TABLE "Product" ADD COLUMN "introConfig" JSONB;

-- Unique index on slug (nullable, so partial)
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug") WHERE "slug" IS NOT NULL;

-- Indexes
CREATE INDEX "Product_thumbnailAssetId_idx" ON "Product"("thumbnailAssetId");
CREATE INDEX "Product_slug_idx" ON "Product"("slug");

-- FK: Product.thumbnailAssetId -> Asset
ALTER TABLE "Product" ADD CONSTRAINT "Product_thumbnailAssetId_fkey"
  FOREIGN KEY ("thumbnailAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ProductDraft (working copy, mirrors ShowroomDraft)
CREATE TABLE "ProductDraft" (
  "id"                    TEXT NOT NULL,
  "productId"             TEXT NOT NULL,
  "configSnapshot"        JSONB NOT NULL DEFAULT '{}',
  "previewToken"          TEXT NOT NULL,
  "previewTokenExpiresAt" TIMESTAMP(3),
  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductDraft_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductDraft_productId_key" ON "ProductDraft"("productId");
CREATE UNIQUE INDEX "ProductDraft_previewToken_key" ON "ProductDraft"("previewToken");
ALTER TABLE "ProductDraft" ADD CONSTRAINT "ProductDraft_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ProductPublishedConfig (snapshot at publish time)
CREATE TABLE "ProductPublishedConfig" (
  "id"             TEXT NOT NULL,
  "productId"      TEXT NOT NULL,
  "configSnapshot" JSONB NOT NULL,
  "publishedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductPublishedConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductPublishedConfig_productId_key" ON "ProductPublishedConfig"("productId");
ALTER TABLE "ProductPublishedConfig" ADD CONSTRAINT "ProductPublishedConfig_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
