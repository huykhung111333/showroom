CREATE TYPE "EnvironmentStatus" AS ENUM ('DRAFT', 'PUBLIC', 'ARCHIVED');

ALTER TABLE "Environment"
ADD COLUMN "status" "EnvironmentStatus" NOT NULL DEFAULT 'PUBLIC';

CREATE INDEX IF NOT EXISTS "Environment_status_idx" ON "Environment"("status");

UPDATE "Environment"
SET "status" = 'PUBLIC'
WHERE "isDefault" = true;
