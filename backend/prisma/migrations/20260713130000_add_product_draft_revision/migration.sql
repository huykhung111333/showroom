-- T8: optimistic-concurrency revision for Product drafts. Existing drafts
-- start at revision 1; new saves that pass a baseRevision only land when it
-- still matches (otherwise the client is stale → 409).
ALTER TABLE "ProductDraft" ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 1;
