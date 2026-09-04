-- Bounded server-confirmed Showroom draft history. Snapshot JSON deliberately
-- retains relative asset keys, never resolved public URLs.
CREATE TABLE "ShowroomDraftRevision" (
    "id" TEXT NOT NULL,
    "showroomId" TEXT NOT NULL,
    "draftVersion" INTEGER NOT NULL,
    "configSnapshot" JSONB NOT NULL,
    "actorUserId" TEXT,
    "actorName" TEXT,
    "reason" TEXT NOT NULL DEFAULT 'SAVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShowroomDraftRevision_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ShowroomDraftRevision_showroomId_createdAt_idx" ON "ShowroomDraftRevision"("showroomId", "createdAt");
CREATE INDEX "ShowroomDraftRevision_showroomId_draftVersion_idx" ON "ShowroomDraftRevision"("showroomId", "draftVersion");

ALTER TABLE "ShowroomDraftRevision" ADD CONSTRAINT "ShowroomDraftRevision_showroomId_fkey"
  FOREIGN KEY ("showroomId") REFERENCES "Showroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
