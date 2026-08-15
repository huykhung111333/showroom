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
