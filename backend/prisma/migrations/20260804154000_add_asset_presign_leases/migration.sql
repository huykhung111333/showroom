CREATE TYPE "AssetPresignLeaseOutcome" AS ENUM (
  'ACTIVE',
  'CAPABILITY_PERSISTED',
  'UNKNOWN'
);

CREATE TABLE "AssetPresignLease" (
  "id" TEXT NOT NULL,
  "scope" TEXT NOT NULL,
  "mayExpireAt" TIMESTAMP(3) NOT NULL,
  "settledAt" TIMESTAMP(3),
  "outcome" "AssetPresignLeaseOutcome" NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AssetPresignLease_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AssetPresignLease_settledAt_mayExpireAt_idx"
ON "AssetPresignLease"("settledAt", "mayExpireAt");
