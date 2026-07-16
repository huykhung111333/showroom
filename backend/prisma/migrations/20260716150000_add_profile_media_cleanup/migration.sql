CREATE TABLE "ProfileMediaCleanup" (
    "id" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" TEXT,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfileMediaCleanup_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProfileMediaCleanup_objectKey_key" ON "ProfileMediaCleanup"("objectKey");
CREATE INDEX "ProfileMediaCleanup_nextAttemptAt_createdAt_idx" ON "ProfileMediaCleanup"("nextAttemptAt", "createdAt");
