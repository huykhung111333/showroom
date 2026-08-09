CREATE TABLE "AssetRuntimeIdentity" (
  "id" TEXT NOT NULL,
  "installationId" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AssetRuntimeIdentity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AssetRuntimeIdentity_singleton_check" CHECK ("id" = 'primary')
);

CREATE UNIQUE INDEX "AssetRuntimeIdentity_installationId_key"
ON "AssetRuntimeIdentity"("installationId");

INSERT INTO "AssetRuntimeIdentity" ("id") VALUES ('primary');
