CREATE TABLE "HotspotClickCount" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "hotspotId" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotspotClickCount_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "HotspotClickCount_productId_idx" ON "HotspotClickCount"("productId");

CREATE UNIQUE INDEX "HotspotClickCount_productId_hotspotId_key" ON "HotspotClickCount"("productId", "hotspotId");

ALTER TABLE "HotspotClickCount" ADD CONSTRAINT "HotspotClickCount_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
