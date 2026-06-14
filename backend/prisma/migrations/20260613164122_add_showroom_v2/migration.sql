-- CreateEnum
CREATE TYPE "ShowroomStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'UNLISTED', 'ARCHIVED');

-- AlterTable
ALTER TABLE "Asset" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
CREATE TABLE "RoomTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isBuiltIn" BOOLEAN NOT NULL DEFAULT false,
    "modelAssetId" TEXT,
    "thumbnailAssetId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoomTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Showroom" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "ShowroomStatus" NOT NULL DEFAULT 'DRAFT',
    "roomTemplateId" TEXT,
    "roomConfig" JSONB,
    "thumbnailAssetId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Showroom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShowroomProduct" (
    "id" TEXT NOT NULL,
    "showroomId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "instanceLabel" TEXT,
    "position" JSONB NOT NULL,
    "rotation" JSONB NOT NULL,
    "scale" JSONB NOT NULL,
    "isInteractive" BOOLEAN NOT NULL DEFAULT true,
    "overrides" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShowroomProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShowroomDraft" (
    "id" TEXT NOT NULL,
    "showroomId" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "previewToken" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShowroomDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RoomTemplate_isBuiltIn_idx" ON "RoomTemplate"("isBuiltIn");

-- CreateIndex
CREATE INDEX "Showroom_status_idx" ON "Showroom"("status");

-- CreateIndex
CREATE INDEX "ShowroomProduct_showroomId_idx" ON "ShowroomProduct"("showroomId");

-- CreateIndex
CREATE INDEX "ShowroomProduct_productId_idx" ON "ShowroomProduct"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "ShowroomDraft_showroomId_key" ON "ShowroomDraft"("showroomId");

-- CreateIndex
CREATE UNIQUE INDEX "ShowroomDraft_previewToken_key" ON "ShowroomDraft"("previewToken");

-- AddForeignKey
ALTER TABLE "RoomTemplate" ADD CONSTRAINT "RoomTemplate_modelAssetId_fkey" FOREIGN KEY ("modelAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoomTemplate" ADD CONSTRAINT "RoomTemplate_thumbnailAssetId_fkey" FOREIGN KEY ("thumbnailAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Showroom" ADD CONSTRAINT "Showroom_roomTemplateId_fkey" FOREIGN KEY ("roomTemplateId") REFERENCES "RoomTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Showroom" ADD CONSTRAINT "Showroom_thumbnailAssetId_fkey" FOREIGN KEY ("thumbnailAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShowroomProduct" ADD CONSTRAINT "ShowroomProduct_showroomId_fkey" FOREIGN KEY ("showroomId") REFERENCES "Showroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShowroomProduct" ADD CONSTRAINT "ShowroomProduct_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShowroomDraft" ADD CONSTRAINT "ShowroomDraft_showroomId_fkey" FOREIGN KEY ("showroomId") REFERENCES "Showroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
