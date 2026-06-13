ALTER TABLE "Environment"
ADD COLUMN "isDefault" BOOLEAN NOT NULL DEFAULT false;

UPDATE "Environment"
SET "isDefault" = true
WHERE "id" = COALESCE(
  (SELECT "id" FROM "Environment" WHERE "id" = 'dawn' LIMIT 1),
  (SELECT "id" FROM "Environment" ORDER BY "createdAt" ASC LIMIT 1)
);

CREATE UNIQUE INDEX "Environment_single_default_idx"
ON "Environment" ("isDefault")
WHERE "isDefault" = true;
