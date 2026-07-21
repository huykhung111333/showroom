import assert from "node:assert/strict";
import { test } from "node:test";
import { parseStorageConfig } from "../src/lib/storageConfig.js";
import { createPublicR2StorageProvider } from "../src/lib/storageProviders/publicR2StorageProvider.js";
import { createR2StorageProvider } from "../src/lib/storageProviders/r2StorageProvider.js";

const config = {
  accountId: "account-id",
  bucketName: "bucket",
  accessKeyId: "placeholder",
  secretAccessKey: "placeholder",
  publicBaseUrl: "https://assets.example.com/base",
};

test("storage config defaults to local and R2 fails fast when incomplete", () => {
  const defaults = parseStorageConfig({});
  assert.equal(defaults.provider, "local");
  assert.equal(defaults.publicVerification.verifyOnValidate, false);
  assert.equal(defaults.publicVerification.enforceAtPublish, false);
  assert.equal(defaults.publicVerification.maxAgeMs, 900_000);
  assert.equal(defaults.publicVerification.timeoutMs, 8_000);
  assert.throws(() => parseStorageConfig({ STORAGE_PROVIDER: "r2" }));
  assert.throws(() =>
    parseStorageConfig({
      STORAGE_PROVIDER: "r2",
      R2_ACCOUNT_ID: "account",
      R2_BUCKET_NAME: "bucket",
      R2_ACCESS_KEY_ID: "key",
      R2_SECRET_ACCESS_KEY: "secret",
      R2_PUBLIC_BASE_URL: "not-a-url",
    }),
  );
  assert.throws(() =>
    parseStorageConfig({
      NODE_ENV: "production",
      STORAGE_PROVIDER: "r2",
      R2_PUBLIC_READ_ONLY: "true",
      R2_BUCKET_NAME: "bucket",
      R2_PUBLIC_BASE_URL: "https://assets.example.com",
    }),
  );
  assert.equal(
    parseStorageConfig({
      NODE_ENV: "development",
      STORAGE_PROVIDER: "r2",
      R2_PUBLIC_READ_ONLY: "true",
      R2_BUCKET_NAME: "bucket",
      R2_PUBLIC_BASE_URL: "https://assets.example.com",
    }).r2.publicReadOnly,
    true,
  );
  const verification = parseStorageConfig({
    ASSET_PUBLIC_VERIFY_ON_VALIDATE: "true",
    ASSET_PUBLIC_ENFORCEMENT: "true",
    ASSET_PUBLIC_VERIFICATION_MAX_AGE_SECONDS: "120",
    ASSET_PUBLIC_VERIFICATION_TIMEOUT_MS: "2500",
  }).publicVerification;
  assert.deepEqual(verification, {
    verifyOnValidate: true,
    enforceAtPublish: true,
    maxAgeMs: 120_000,
    timeoutMs: 2_500,
  });
  assert.throws(() => parseStorageConfig({ ASSET_PUBLIC_ENFORCEMENT: "yes" }));
});

test("R2 provider normalizes public URLs, HEAD inspection, Range reads, and presigned PUT", async () => {
  const commands = [];
  const client = {
    async send(command) {
      commands.push(command);
      if (command.constructor.name === "GetObjectCommand") {
        return { Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } };
      }
      return {
        ContentLength: 123,
        ContentType: "model/gltf-binary",
        ETag: '"etag-value"',
        ChecksumSHA256: "checksum",
      };
    },
  };
  const provider = createR2StorageProvider({
    config,
    client,
    getSignedUrl: async (_client, command, options) => {
      assert.equal(command.input.IfNoneMatch, "*");
      assert.equal(options.expiresIn, 900);
      return "https://upload.example/presigned";
    },
  });

  assert.equal(provider.resolvePublicUrl("products/vase/model.glb"), "https://assets.example.com/base/products/vase/model.glb");
  assert.equal(await provider.exists("products/vase/model.glb"), true);
  const inspection = await provider.inspect("products/vase/model.glb");
  assert.deepEqual(inspection, {
    key: "products/vase/model.glb",
    extension: ".glb",
    mimeType: "model/gltf-binary",
    sizeBytes: 123,
    etag: "etag-value",
    checksum: "checksum",
  });
  assert.deepEqual(await provider.readHeader("products/vase/model.glb", 3), Buffer.from([1, 2, 3]));
  assert.equal(commands.at(-1).input.Range, "bytes=0-2");
  assert.deepEqual(await provider.readRange("products/vase/model.glb", 20, 3), Buffer.from([1, 2, 3]));
  assert.equal(commands.at(-1).input.Range, "bytes=20-22");
  const upload = await provider.createPresignedUpload({
    key: "products/vase/model.glb",
    contentType: "model/gltf-binary",
    expiresIn: 900,
  });
  assert.equal(upload.headers["If-None-Match"], "*");
  await provider.promoteObject("uploads/asset/source.glb", "products/vase/model.glb");
  assert.equal(commands.at(-2).constructor.name, "CopyObjectCommand");
  assert.equal(commands.at(-2).input.CopySource, "bucket/uploads/asset/source.glb");
  assert.equal(commands.at(-2).input.Key, "products/vase/model.glb");
  assert.equal(commands.at(-1).constructor.name, "DeleteObjectCommand");
});

test("R2 provider maps missing and SDK failures without leaking raw errors", async () => {
  const missing = createR2StorageProvider({
    config,
    client: { send: async () => { const error = new Error("raw"); error.name = "NotFound"; throw error; } },
  });
  assert.equal(await missing.exists("missing.glb"), false);
  await assert.rejects(() => missing.inspect("missing.glb"), (error) => error.code === "STORAGE_OBJECT_MISSING");

  const failed = createR2StorageProvider({
    config,
    client: { send: async () => { throw new Error("secret raw SDK message"); } },
  });
  await assert.rejects(
    () => failed.inspect("failed.glb"),
    (error) => error.code === "STORAGE_OPERATION_FAILED" && !error.message.includes("secret"),
  );
});

test("development public R2 provider inspects and reads assets without private credentials", async () => {
  const provider = createPublicR2StorageProvider({
    config: { publicBaseUrl: "https://assets.example.com" },
    fetchImpl: async (_url, options = {}) => {
      if (options.method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: {
            "content-length": "12",
            "content-type": "model/gltf-binary",
            etag: '"etag-value"',
          },
        });
      }
      return new Response(Buffer.from("glTF"), { status: 206 });
    },
  });

  assert.equal(provider.name, "r2");
  assert.equal(provider.capabilities.directUpload, false);
  assert.equal(await provider.exists("public/products/chair/model/original.glb"), true);
  assert.equal(
    (await provider.inspect("public/products/chair/model/original.glb")).sizeBytes,
    12,
  );
  assert.deepEqual(
    await provider.readHeader("public/products/chair/model/original.glb", 4),
    Buffer.from("glTF"),
  );
});
