/*
  Warnings:

  - Made the column `description` on table `Hotspot` required. This step will fail if there are existing NULL values in that column.
  - Made the column `description` on table `TourStep` required. This step will fail if there are existing NULL values in that column.

*/
-- AlterTable
ALTER TABLE "Hotspot" ALTER COLUMN "description" SET NOT NULL;

-- AlterTable
ALTER TABLE "TourStep" ALTER COLUMN "description" SET NOT NULL;
