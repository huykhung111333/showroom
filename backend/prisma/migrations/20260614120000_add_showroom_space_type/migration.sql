-- CreateEnum
CREATE TYPE "ShowroomSpaceType" AS ENUM ('INFINITE_STUDIO', 'BOUNDED_ROOM', 'TEMPLATE');

-- AlterTable: add spaceType column defaulting to INFINITE_STUDIO
ALTER TABLE "Showroom" ADD COLUMN "spaceType" "ShowroomSpaceType" NOT NULL DEFAULT 'INFINITE_STUDIO';

-- Backfill: existing showrooms with a roomTemplateId are TEMPLATE spaces
UPDATE "Showroom" SET "spaceType" = 'TEMPLATE' WHERE "roomTemplateId" IS NOT NULL;

-- Backfill: existing showrooms without a roomTemplateId are BOUNDED_ROOM spaces
-- (they predate the SpaceType system; INFINITE_STUDIO is for new showrooms only)
UPDATE "Showroom" SET "spaceType" = 'BOUNDED_ROOM' WHERE "roomTemplateId" IS NULL;
