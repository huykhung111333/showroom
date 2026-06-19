-- Add ProductPreset table for built-in and custom editor presets
CREATE TABLE "ProductPreset" (
  "id"               TEXT NOT NULL,
  "name"             TEXT NOT NULL,
  "category"         TEXT NOT NULL,
  "isBuiltIn"        BOOLEAN NOT NULL DEFAULT true,
  "config"           JSONB NOT NULL,
  "thumbnailAssetId" TEXT,
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductPreset_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductPreset_name_key" ON "ProductPreset"("name");
CREATE INDEX "ProductPreset_category_isBuiltIn_idx" ON "ProductPreset"("category", "isBuiltIn");
