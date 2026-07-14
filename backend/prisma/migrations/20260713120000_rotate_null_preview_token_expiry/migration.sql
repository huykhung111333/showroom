-- T9: preview tokens created before the TTL was enforced have
-- previewTokenExpiresAt = NULL, i.e. they never expire. Per the accepted
-- cut-over policy, rotate every such token to a fresh value AND give it a
-- 7-day expiry, so any previously shared (and possibly leaked) infinite
-- preview URL stops working. Only NULL-expiry rows are touched; tokens that
-- already carry an expiry keep it until it lapses.

UPDATE "ProductDraft"
SET "previewToken" = gen_random_uuid()::text,
    "previewTokenExpiresAt" = NOW() + INTERVAL '7 days'
WHERE "previewTokenExpiresAt" IS NULL;

UPDATE "ShowroomDraft"
SET "previewToken" = gen_random_uuid()::text,
    "previewTokenExpiresAt" = NOW() + INTERVAL '7 days'
WHERE "previewTokenExpiresAt" IS NULL;
