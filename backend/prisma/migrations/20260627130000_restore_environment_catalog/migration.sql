CREATE TABLE IF NOT EXISTS "Environment" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "hdrUrl" TEXT NOT NULL,
  "hdrAssetId" TEXT,
  "ambientIntensity" DOUBLE PRECISION NOT NULL DEFAULT 0.8,
  "directionalIntensity" DOUBLE PRECISION NOT NULL DEFAULT 1.2,
  "directionalPosition" JSONB NOT NULL DEFAULT '[4,6,4]'::jsonb,
  "environmentIntensity" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "backgroundMode" TEXT NOT NULL DEFAULT 'color',
  "backgroundColor" TEXT NOT NULL DEFAULT '#f2f0eb',
  "backgroundBlurriness" DOUBLE PRECISION NOT NULL DEFAULT 0.35,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Environment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "Environment_hdrAssetId_idx" ON "Environment"("hdrAssetId");

CREATE UNIQUE INDEX IF NOT EXISTS "Environment_single_default_idx"
ON "Environment" ("isDefault")
WHERE "isDefault" = true;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'Environment_hdrAssetId_fkey'
  ) THEN
    ALTER TABLE "Environment"
    ADD CONSTRAINT "Environment_hdrAssetId_fkey"
    FOREIGN KEY ("hdrAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
