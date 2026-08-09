import assert from "node:assert/strict";
import { test } from "node:test";
import { isAssetStorageKeyAllowed, validateUploadDeclaration } from "../src/lib/assetRules.js";
import { resolveAssetForKey } from "../src/lib/assetService.js";
import { assetCreateSchema, assetUpdateSchema } from "../src/validation/assetSchemas.js";

test("Asset boundaries reserve profile-media and cleanup quarantine namespaces", () => {
  for (const key of [
    "cleanup-quarantine/00000000-0000-0000-0000-000000000000/models/recovery.glb",
    "Cleanup-Quarantine/00000000-0000-0000-0000-000000000000/models/recovery.glb",
    "user-content/avatars/user/avatar.webp",
    "user-content/avatar-uploads/user/upload/source",
  ]) {
    assert.equal(isAssetStorageKeyAllowed(key), false);
    assert.equal(assetCreateSchema.safeParse({ key, kind: "IMAGE" }).success, false);
    assert.equal(assetUpdateSchema.safeParse({ key }).success, false);
    assert.throws(() => validateUploadDeclaration({
      key,
      kind: "IMAGE",
      filename: "avatar.webp",
      declaredSizeBytes: 1,
      declaredContentType: "image/webp",
      maxSizeBytes: 10,
    }), (error) => error.status === 400);
  }
  assert.equal(isAssetStorageKeyAllowed("images/catalog/product.webp"), true);
});

test("canonical key resolver rejects reserved keys before database access", async () => {
  let databaseCalls = 0;
  const client = {
    asset: {
      findUnique: async () => { databaseCalls += 1; },
      create: async () => { databaseCalls += 1; },
    },
  };
  await assert.rejects(
    () => resolveAssetForKey("cleanup-quarantine/00000000-0000-0000-0000-000000000000/models/recovery.glb", "MODEL", client),
    (error) => error.status === 400,
  );
  assert.equal(databaseCalls, 0);
});
