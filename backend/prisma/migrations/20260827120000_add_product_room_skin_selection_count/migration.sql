CREATE TABLE "ProductRoomSkinSelectionCount" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "roomSkinId" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductRoomSkinSelectionCount_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ProductRoomSkinSelectionCount_productId_idx"
ON "ProductRoomSkinSelectionCount"("productId");

CREATE UNIQUE INDEX "ProductRoomSkinSelectionCount_productId_roomSkinId_key"
ON "ProductRoomSkinSelectionCount"("productId", "roomSkinId");

ALTER TABLE "ProductRoomSkinSelectionCount"
ADD CONSTRAINT "ProductRoomSkinSelectionCount_productId_fkey"
FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
