ALTER TABLE "Hotspot" ADD COLUMN "displayOrder" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX "Hotspot_productId_displayOrder_idx" ON "Hotspot"("productId", "displayOrder");
