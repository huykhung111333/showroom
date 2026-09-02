-- Google-only Customers have no local password. The database constraint keeps
-- every STAFF account on a local-password authentication path.
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE "User" ADD CONSTRAINT "User_staff_passwordHash_check"
  CHECK ("accountType" = 'CUSTOMER' OR "passwordHash" IS NOT NULL);

-- CreateEnum
CREATE TYPE "AccountIdentityProvider" AS ENUM ('GOOGLE');

-- CreateEnum
CREATE TYPE "OAuthTransactionPurpose" AS ENUM ('LOGIN', 'LINK', 'CLOSE');

-- CreateTable
CREATE TABLE "AccountIdentity" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "AccountIdentityProvider" NOT NULL,
    "subject" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AccountIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OAuthTransaction" (
    "id" TEXT NOT NULL,
    "stateHash" TEXT NOT NULL,
    "purpose" "OAuthTransactionPurpose" NOT NULL DEFAULT 'LOGIN',
    "userId" TEXT,
    "sessionId" TEXT,
    "returnPath" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OAuthTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClosedGoogleIdentityTombstone" (
    "id" TEXT NOT NULL,
    "keyVersion" TEXT NOT NULL,
    "subjectHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClosedGoogleIdentityTombstone_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccountIdentity_provider_subject_key" ON "AccountIdentity"("provider", "subject");
CREATE UNIQUE INDEX "AccountIdentity_userId_provider_key" ON "AccountIdentity"("userId", "provider");
CREATE INDEX "AccountIdentity_userId_idx" ON "AccountIdentity"("userId");
CREATE UNIQUE INDEX "OAuthTransaction_stateHash_key" ON "OAuthTransaction"("stateHash");
CREATE INDEX "OAuthTransaction_expiresAt_idx" ON "OAuthTransaction"("expiresAt");
CREATE INDEX "OAuthTransaction_userId_sessionId_purpose_expiresAt_idx" ON "OAuthTransaction"("userId", "sessionId", "purpose", "expiresAt");
CREATE UNIQUE INDEX "ClosedGoogleIdentityTombstone_keyVersion_subjectHash_key" ON "ClosedGoogleIdentityTombstone"("keyVersion", "subjectHash");
CREATE INDEX "ClosedGoogleIdentityTombstone_expiresAt_idx" ON "ClosedGoogleIdentityTombstone"("expiresAt");

-- AddForeignKey
ALTER TABLE "AccountIdentity" ADD CONSTRAINT "AccountIdentity_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OAuthTransaction" ADD CONSTRAINT "OAuthTransaction_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
