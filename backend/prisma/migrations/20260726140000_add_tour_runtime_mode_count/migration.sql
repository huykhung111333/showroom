CREATE TABLE "TourRuntimeModeCount" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TourRuntimeModeCount_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TourRuntimeModeCount_productId_idx" ON "TourRuntimeModeCount"("productId");

CREATE UNIQUE INDEX "TourRuntimeModeCount_productId_mode_key" ON "TourRuntimeModeCount"("productId", "mode");

ALTER TABLE "TourRuntimeModeCount" ADD CONSTRAINT "TourRuntimeModeCount_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
