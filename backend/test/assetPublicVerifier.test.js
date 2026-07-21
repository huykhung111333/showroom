import assert from "node:assert/strict";
import test from "node:test";
import { isPublicVerificationFresh, verifyPublicAsset } from "../src/lib/assetPublicVerifier.js";

const asset = { key: "models/example.glb", sizeBytes: 12, mimeType: "model/gltf-binary" };
const headers = (values) => ({ get: (key) => values[key.toLowerCase()] ?? null });

test("marks a DB-ready asset unavailable when its public origin returns 404", async () => {
  const result = await verifyPublicAsset(asset, { resolvePublicUrl: () => "https://assets.test/models/example.glb", fetchImpl: async () => ({ ok: false, status: 404, headers: headers({}) }) });
  assert.equal(result.availability, "UNAVAILABLE");
  assert.equal(result.error.code, "PUBLIC_HTTP_404");
});

test("falls back to range GET when the public worker rejects HEAD", async () => {
  const calls = [];
  const result = await verifyPublicAsset(asset, { resolvePublicUrl: () => "https://assets.test/models/example.glb", fetchImpl: async (_url, init) => {
    calls.push(init.method);
    return init.method === "HEAD"
      ? { ok: false, status: 405, headers: headers({}) }
      : { ok: true, status: 206, headers: headers({ "content-length": "1", "content-range": "bytes 0-0/12", "content-type": "model/gltf-binary", etag: '"abc"' }) };
  } });
  assert.deepEqual(calls, ["HEAD", "GET"]);
  assert.equal(result.availability, "AVAILABLE");
  assert.equal(result.etag, "abc");
});

test("requires a fresh successful public verification", () => {
  assert.equal(isPublicVerificationFresh({ publicAvailability: "AVAILABLE", lastPublicVerifiedAt: new Date() }), true);
  assert.equal(isPublicVerificationFresh({ publicAvailability: "AVAILABLE", lastPublicVerifiedAt: new Date(0) }), false);
});
