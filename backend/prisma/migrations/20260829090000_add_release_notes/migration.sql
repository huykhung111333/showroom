CREATE TYPE "ReleaseNoteStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

CREATE TABLE "ReleaseNote" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    "status" "ReleaseNoteStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReleaseNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ReleaseNoteImage" (
    "id" TEXT NOT NULL,
    "releaseNoteId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReleaseNoteImage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ReleaseNote_status_publishedAt_id_idx" ON "ReleaseNote"("status", "publishedAt", "id");
CREATE INDEX "ReleaseNote_createdByUserId_createdAt_idx" ON "ReleaseNote"("createdByUserId", "createdAt");
CREATE UNIQUE INDEX "ReleaseNoteImage_releaseNoteId_assetId_key" ON "ReleaseNoteImage"("releaseNoteId", "assetId");
CREATE INDEX "ReleaseNoteImage_assetId_idx" ON "ReleaseNoteImage"("assetId");

ALTER TABLE "ReleaseNote"
  ADD CONSTRAINT "ReleaseNote_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ReleaseNoteImage"
  ADD CONSTRAINT "ReleaseNoteImage_releaseNoteId_fkey"
  FOREIGN KEY ("releaseNoteId") REFERENCES "ReleaseNote"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "ReleaseNoteImage_assetId_fkey"
  FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
