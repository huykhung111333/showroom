-- AlterTable: mark a placement as the room's own walls/floor shell
ALTER TABLE "ShowroomPlacement" ADD COLUMN "isRoomShell" BOOLEAN NOT NULL DEFAULT false;
