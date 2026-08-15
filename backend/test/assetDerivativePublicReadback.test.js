import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { verifyPublicDerivativeObject } from "../src/lib/assetDerivativeWorkerService.js";

test("public derivative read-back streams and verifies the published checksum", async () => {
  const body = Buffer.alloc(6 * 1024 * 1024, 7);
  const sha256 = createHash("sha256").update(body).digest("hex");
  const result = await verifyPublicDerivativeObject({
    publicUrl: "https://cdn.example/derived.glb",
    expectedSha256: sha256,
    expectedSizeBytes: body.length,
    maxBytes: body.length,
    attempts: 1,
    fetchImpl: async () => new Response(body),
  });
  assert.equal(result.sha256, sha256);
  assert.equal(result.sizeBytes, body.length);
});

test("public derivative read-back fails closed on checksum mismatch", async () => {
  await assert.rejects(() => verifyPublicDerivativeObject({
    publicUrl: "https://cdn.example/derived.glb",
    expectedSha256: "0".repeat(64),
    expectedSizeBytes: 3,
    maxBytes: 3,
    attempts: 1,
    fetchImpl: async () => new Response(Buffer.from("abc")),
  }), (error) => error.code === "DERIVATIVE_PUBLIC_CHECKSUM_MISMATCH");
});
