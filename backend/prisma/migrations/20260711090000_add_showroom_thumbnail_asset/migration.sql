ALTER TABLE "Showroom" ADD COLUMN "thumbnailAssetId" TEXT;

CREATE INDEX "Showroom_thumbnailAssetId_idx" ON "Showroom"("thumbnailAssetId");

ALTER TABLE "Showroom" ADD CONSTRAINT "Showroom_thumbnailAssetId_fkey"
  FOREIGN KEY ("thumbnailAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;
