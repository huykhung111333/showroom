import assert from "node:assert/strict";
import { test } from "node:test";
import { isAssetStorageKeyAllowed, validateUploadDeclaration } from "../src/lib/assetRules.js";
import { assetCreateSchema, assetUpdateSchema } from "../src/validation/assetSchemas.js";

test("preview artifact namespaces are reserved from admin and upload declarations", () => {
  const key = "public/previews/v3/system-preview.webp";

  assert.equal(isAssetStorageKeyAllowed(key), false);
  assert.equal(assetCreateSchema.safeParse({ key, kind: "IMAGE" }).success, false);
  assert.equal(assetUpdateSchema.safeParse({ key }).success, false);
  assert.throws(() => validateUploadDeclaration({
    key,
    kind: "IMAGE",
    filename: "system-preview.webp",
    declaredSizeBytes: 1,
    declaredContentType: "image/webp",
    maxSizeBytes: 10,
  }), (error) => error.status === 400);
});
