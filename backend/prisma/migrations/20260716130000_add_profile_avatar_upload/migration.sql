CREATE TYPE "ProfileAvatarUploadState" AS ENUM (
  'PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'EXPIRED', 'CANCELED'
);

CREATE TABLE "ProfileAvatarUpload" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "stagingKey" TEXT NOT NULL,
  "finalKey" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "declaredSizeBytes" BIGINT NOT NULL,
  "state" "ProfileAvatarUploadState" NOT NULL DEFAULT 'PENDING',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "failureCode" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "ProfileAvatarUpload_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProfileAvatarUpload_finalKey_key" ON "ProfileAvatarUpload"("finalKey");
CREATE INDEX "ProfileAvatarUpload_userId_state_createdAt_idx" ON "ProfileAvatarUpload"("userId", "state", "createdAt");

ALTER TABLE "ProfileAvatarUpload"
ADD CONSTRAINT "ProfileAvatarUpload_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
