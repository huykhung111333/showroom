-- ProductPreset was collaterally dropped by
-- 20260619200000_remove_showroom_environment_roomtemplate (a blanket cleanup of
-- the legacy showroom/environment layer that also listed this unrelated
-- product-editor table). It was never recreated, so `prisma.productPreset` has
-- been unusable in every environment since. Restore it, mirroring the
-- `IF NOT EXISTS` guard style used by 20260627130000_restore_environment_catalog
-- for the same situation with the Environment table.
CREATE TABLE IF NOT EXISTS "ProductPreset" (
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

CREATE UNIQUE INDEX IF NOT EXISTS "ProductPreset_name_key" ON "ProductPreset"("name");
CREATE INDEX IF NOT EXISTS "ProductPreset_category_isBuiltIn_idx" ON "ProductPreset"("category", "isBuiltIn");
