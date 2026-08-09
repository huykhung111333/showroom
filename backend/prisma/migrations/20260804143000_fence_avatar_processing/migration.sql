ALTER TABLE "ProfileAvatarUpload"
ADD COLUMN "capabilityExpiresAt" TIMESTAMP(3),
ADD COLUMN "processingToken" TEXT,
ADD COLUMN "startedProcessingAt" TIMESTAMP(3),
ADD COLUMN "finalChecksum" TEXT;

CREATE UNIQUE INDEX "ProfileAvatarUpload_processingToken_key"
ON "ProfileAvatarUpload"("processingToken");

ALTER TABLE "ProfileMediaCleanup"
ADD COLUMN "expectedChecksum" TEXT;
