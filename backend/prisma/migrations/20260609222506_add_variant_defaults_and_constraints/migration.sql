-- AlterTable
ALTER TABLE "Product"
ADD COLUMN "defaultColorId" TEXT,
ADD COLUMN "defaultMaterialId" TEXT;

-- AlterTable
ALTER TABLE "ProductColor"
ADD COLUMN "preserveOriginal" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "ProductMaterial"
ADD COLUMN "preserveOriginal" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "TourStep_productId_order_key" ON "TourStep"("productId", "order");
