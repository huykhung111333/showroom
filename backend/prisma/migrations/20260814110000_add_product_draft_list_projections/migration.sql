-- Admin lists display draft metadata, while Product remains the public/published
-- projection. Keep list filtering and sorting on a dedicated draft projection
-- instead of exposing unpublished text through Product.name/description.
ALTER TABLE "ProductDraft"
  ADD COLUMN "listName" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "listDescription" TEXT;

UPDATE "ProductDraft" AS draft
SET
  "listName" = COALESCE(NULLIF(BTRIM(draft."configSnapshot" ->> 'name'), ''), product."name"),
  "listDescription" = CASE
    WHEN jsonb_typeof(draft."configSnapshot" -> 'description') = 'string'
      THEN draft."configSnapshot" ->> 'description'
    WHEN draft."configSnapshot" ? 'description'
      AND draft."configSnapshot" -> 'description' = 'null'::jsonb
      THEN NULL
    ELSE product."description"
  END
FROM "Product" AS product
WHERE product."id" = draft."productId";

CREATE INDEX "ProductDraft_listName_idx" ON "ProductDraft"("listName");
