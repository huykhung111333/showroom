import assert from "node:assert/strict";
import { test } from "node:test";
import { isAssetStorageKeyAllowed, validateUploadDeclaration } from "../src/lib/assetRules.js";
import { resolveAssetForKey } from "../src/lib/assetService.js";
import { assetCreateSchema, assetPreviewRegenerateSchema, assetUpdateSchema } from "../src/validation/assetSchemas.js";

test("Asset boundaries reserve profile-media namespaces", () => {
  for (const key of [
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

test("manual preview regeneration accepts only bounded composition overrides", () => {
  assert.deepEqual(assetPreviewRegenerateSchema.parse({
    renderProfile: { camera: { mode: "THREE_QUARTER_LEFT" }, background: { mode: "STUDIO_NEUTRAL" } },
  }), {
    renderProfile: { camera: { mode: "THREE_QUARTER_LEFT" }, background: { mode: "STUDIO_NEUTRAL" } },
  });
  assert.equal(assetPreviewRegenerateSchema.safeParse({
    renderProfile: { camera: { mode: "VISITOR_CAMERA" } },
  }).success, false);
});

test("canonical key resolver rejects profile media before database access", async () => {
  let databaseCalls = 0;
  const client = {
    asset: {
      findUnique: async () => { databaseCalls += 1; },
      create: async () => { databaseCalls += 1; },
    },
  };
  await assert.rejects(
    () => resolveAssetForKey("user-content/avatars/user/avatar.webp", "IMAGE", client),
    (error) => error.status === 400,
  );
  assert.equal(databaseCalls, 0);
});
