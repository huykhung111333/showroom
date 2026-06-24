CREATE TYPE "ShowroomStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');
CREATE TYPE "ShowroomSpaceType" AS ENUM ('INFINITE_STUDIO', 'BOUNDED_ROOM', 'TEMPLATE');

CREATE TABLE "ShowroomTemplate" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "isBuiltIn" BOOLEAN NOT NULL DEFAULT false,
  "modelAssetId" TEXT,
  "thumbnailAssetId" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ShowroomTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Showroom" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT,
  "description" TEXT,
  "status" "ShowroomStatus" NOT NULL DEFAULT 'DRAFT',
  "spaceType" "ShowroomSpaceType" NOT NULL DEFAULT 'INFINITE_STUDIO',
  "templateId" TEXT,
  "roomConfig" JSONB,
  "lightingConfig" JSONB,
  "backgroundConfig" JSONB,
  "floorConfig" JSONB,
  "wallConfig" JSONB,
  "startCamera" JSONB,
  "introConfig" JSONB,
  "uiConfig" JSONB,
  "publishedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Showroom_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ShowroomPlacement" (
  "id" TEXT NOT NULL,
  "showroomId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "linkedProductId" TEXT,
  "instanceLabel" TEXT,
  "position" JSONB NOT NULL,
  "rotation" JSONB NOT NULL,
  "scale" JSONB NOT NULL,
  "visible" BOOLEAN NOT NULL DEFAULT true,
  "isInteractive" BOOLEAN NOT NULL DEFAULT true,
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "focusCamera" JSONB,
  "labelConfig" JSONB,
  "overrides" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ShowroomPlacement_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ShowroomDraft" (
  "id" TEXT NOT NULL,
  "showroomId" TEXT NOT NULL,
  "configSnapshot" JSONB NOT NULL DEFAULT '{}',
  "previewToken" TEXT NOT NULL,
  "previewTokenExpiresAt" TIMESTAMP(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ShowroomDraft_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ShowroomPublishedConfig" (
  "id" TEXT NOT NULL,
  "showroomId" TEXT NOT NULL,
  "configSnapshot" JSONB NOT NULL,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ShowroomPublishedConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Showroom_slug_key" ON "Showroom"("slug");
CREATE UNIQUE INDEX "ShowroomDraft_showroomId_key" ON "ShowroomDraft"("showroomId");
CREATE UNIQUE INDEX "ShowroomDraft_previewToken_key" ON "ShowroomDraft"("previewToken");
CREATE UNIQUE INDEX "ShowroomPublishedConfig_showroomId_key" ON "ShowroomPublishedConfig"("showroomId");

CREATE INDEX "ShowroomTemplate_isBuiltIn_idx" ON "ShowroomTemplate"("isBuiltIn");
CREATE INDEX "ShowroomTemplate_modelAssetId_idx" ON "ShowroomTemplate"("modelAssetId");
CREATE INDEX "ShowroomTemplate_thumbnailAssetId_idx" ON "ShowroomTemplate"("thumbnailAssetId");
CREATE INDEX "Showroom_status_idx" ON "Showroom"("status");
CREATE INDEX "Showroom_spaceType_idx" ON "Showroom"("spaceType");
CREATE INDEX "Showroom_templateId_idx" ON "Showroom"("templateId");
CREATE INDEX "Showroom_slug_idx" ON "Showroom"("slug");
CREATE INDEX "ShowroomPlacement_showroomId_idx" ON "ShowroomPlacement"("showroomId");
CREATE INDEX "ShowroomPlacement_assetId_idx" ON "ShowroomPlacement"("assetId");
CREATE INDEX "ShowroomPlacement_linkedProductId_idx" ON "ShowroomPlacement"("linkedProductId");
CREATE INDEX "ShowroomPlacement_showroomId_displayOrder_idx" ON "ShowroomPlacement"("showroomId", "displayOrder");

ALTER TABLE "ShowroomTemplate"
  ADD CONSTRAINT "ShowroomTemplate_modelAssetId_fkey"
  FOREIGN KEY ("modelAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ShowroomTemplate"
  ADD CONSTRAINT "ShowroomTemplate_thumbnailAssetId_fkey"
  FOREIGN KEY ("thumbnailAssetId") REFERENCES "Asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Showroom"
  ADD CONSTRAINT "Showroom_templateId_fkey"
  FOREIGN KEY ("templateId") REFERENCES "ShowroomTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ShowroomPlacement"
  ADD CONSTRAINT "ShowroomPlacement_showroomId_fkey"
  FOREIGN KEY ("showroomId") REFERENCES "Showroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ShowroomPlacement"
  ADD CONSTRAINT "ShowroomPlacement_assetId_fkey"
  FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ShowroomPlacement"
  ADD CONSTRAINT "ShowroomPlacement_linkedProductId_fkey"
  FOREIGN KEY ("linkedProductId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ShowroomDraft"
  ADD CONSTRAINT "ShowroomDraft_showroomId_fkey"
  FOREIGN KEY ("showroomId") REFERENCES "Showroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ShowroomPublishedConfig"
  ADD CONSTRAINT "ShowroomPublishedConfig_showroomId_fkey"
  FOREIGN KEY ("showroomId") REFERENCES "Showroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
