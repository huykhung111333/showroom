-- Existing products are live in production today. Add the new lifecycle with
-- a DRAFT default for future inserts, then explicitly preserve existing rows.
CREATE TYPE "ProductStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

ALTER TABLE "Product"
ADD COLUMN "status" "ProductStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN "publishedAt" TIMESTAMP(3);

UPDATE "Product"
SET
  "status" = 'PUBLISHED',
  "publishedAt" = COALESCE("publishedAt", CURRENT_TIMESTAMP);

CREATE INDEX "Product_status_idx" ON "Product"("status");
