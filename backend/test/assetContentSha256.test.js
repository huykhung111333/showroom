import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectAssetCandidate } from "../src/lib/assetService.js";

const SHA256 = "c".repeat(64);

test("asset inspection records an authoritative SHA-256 from a bounded provider stream", async () => {
  const glbHeader = Buffer.alloc(12);
  glbHeader.write("glTF", 0, "ascii");
  glbHeader.writeUInt32LE(2, 4);
  glbHeader.writeUInt32LE(12, 8);
  let hashOptions;
  const result = await inspectAssetCandidate(
    { kind: "MODEL", metadata: null },
    "models/example.glb",
    {
      inspect: async () => ({
        extension: ".glb",
        mimeType: "model/gltf-binary",
        sizeBytes: 12,
        etag: "not-a-content-hash",
        checksum: null,
      }),
      readHeader: async () => glbHeader,
      readRange: async () => glbHeader,
      async hashObject(_key, options) {
        hashOptions = options;
        return { sizeBytes: 12, sha256: SHA256 };
      },
    },
  );

  assert.deepEqual(result.errors, []);
  assert.equal(result.contentSha256, SHA256);
  assert.equal(hashOptions.expectedSizeBytes, 12);
  assert.ok(hashOptions.maxBytes >= 12);
});

test("HDR inspection records the same authoritative SHA-256 contract", async () => {
  const result = await inspectAssetCandidate(
    { kind: "HDR", metadata: null },
    "environments/example.hdr",
    {
      inspect: async () => ({ extension: ".hdr", mimeType: "image/vnd.radiance", sizeBytes: 16, etag: null }),
      readHeader: async () => Buffer.from("#?RADIANCE\nFORMAT"),
      async hashObject(_key, options) {
        assert.equal(options.expectedSizeBytes, 16);
        return { sizeBytes: 16, sha256: SHA256 };
      },
    },
  );

  assert.deepEqual(result.errors, []);
  assert.equal(result.contentSha256, SHA256);
});

test("glTF validation rejects an external dependency before it becomes READY", async () => {
  const document = Buffer.from(JSON.stringify({ asset: { version: "2.0" }, buffers: [{ uri: "https://bad.example/model.bin" }] }));
  const result = await inspectAssetCandidate(
    { kind: "MODEL", metadata: null },
    "models/chair/scene.gltf",
    {
      inspect: async () => ({ extension: ".gltf", mimeType: "model/gltf+json", sizeBytes: document.length, etag: null }),
      readHeader: async () => document.subarray(0, 128),
      readObject: async () => ({ body: document }),
      readRange: async () => Buffer.alloc(0),
      hashObject: async () => ({ sha256: SHA256 }),
    },
  );
  assert.ok(result.errors.some((error) => error.code === "GLTF_DEPENDENCY_INVALID"));
});
