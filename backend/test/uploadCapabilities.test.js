import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

process.env.ADMIN_API_KEY ??= "test-admin-key";
process.env.STORAGE_PROVIDER = "local";

const { storageProvider } = await import("../src/lib/storageProvider.js");
const { serializeUploadCapabilities } = await import("../src/lib/uploadService.js");

const originalProvider = { name: storageProvider.name, capabilities: { ...storageProvider.capabilities } };

afterEach(() => {
  storageProvider.name = originalProvider.name;
  storageProvider.capabilities = { ...originalProvider.capabilities };
});

test("directUploadReason is null when directUpload is available", () => {
  storageProvider.name = "local";
  storageProvider.capabilities = { directUpload: true };

  const caps = serializeUploadCapabilities();
  assert.equal(caps.directUpload, true);
  assert.equal(caps.directUploadReason, null);
});

test("directUploadReason is R2_READ_ONLY when provider is r2 and directUpload is false", () => {
  storageProvider.name = "r2";
  storageProvider.capabilities = { directUpload: false };

  const caps = serializeUploadCapabilities();
  assert.equal(caps.directUpload, false);
  assert.equal(caps.directUploadReason, "R2_READ_ONLY");
});

test("directUploadReason is null when provider is r2 but directUpload is true", () => {
  storageProvider.name = "r2";
  storageProvider.capabilities = { directUpload: true };

  const caps = serializeUploadCapabilities();
  assert.equal(caps.directUpload, true);
  assert.equal(caps.directUploadReason, null);
});

test("capabilities response includes provider name and maxBytesByKind", () => {
  storageProvider.name = "local";
  storageProvider.capabilities = { directUpload: true };

  const caps = serializeUploadCapabilities();
  assert.equal(caps.provider, "local");
  assert.ok(typeof caps.maxBytesByKind === "object" && caps.maxBytesByKind !== null);
  assert.ok(typeof caps.maxBytesByKind.MODEL === "number");
});
