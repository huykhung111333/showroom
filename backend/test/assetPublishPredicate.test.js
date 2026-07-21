import assert from "node:assert/strict";
import test from "node:test";
import { getAssetPublishIssue, refreshPublicVerificationForAssets } from "../src/lib/assetService.js";

const NOW = new Date("2026-07-21T10:00:00.000Z");

function readyAsset(overrides = {}) {
  return {
    kind: "MODEL",
    status: "READY",
    validationErrors: null,
    publicAvailability: "AVAILABLE",
    lastPublicVerifiedAt: new Date("2026-07-21T09:55:00.000Z"),
    ...overrides,
  };
}

test("returns structured readiness and kind issues", () => {
  assert.equal(getAssetPublishIssue(readyAsset(), "MODEL", "model", { enforcePublic: true, now: NOW }), null);
  assert.equal(getAssetPublishIssue(null, "MODEL", "model")?.code, "ASSET_RECORD_MISSING");
  assert.equal(getAssetPublishIssue(readyAsset({ kind: "IMAGE" }), "MODEL", "model")?.code, "ASSET_KIND_MISMATCH");
  assert.equal(getAssetPublishIssue(readyAsset({ status: "INVALID" }), "MODEL", "model")?.code, "ASSET_NOT_READY");
  assert.equal(getAssetPublishIssue(readyAsset({ validationErrors: [{ code: "BAD" }] }), "MODEL", "model")?.code, "ASSET_VALIDATION_FAILED");
});

test("distinguishes unknown, unavailable, and stale public assets", () => {
  const options = { enforcePublic: true, now: NOW, maxAgeMs: 10 * 60 * 1000, field: "modelAssetId" };
  const unknown = getAssetPublishIssue(readyAsset({ publicAvailability: "UNKNOWN", lastPublicVerifiedAt: null }), "MODEL", "model", options);
  const unavailable = getAssetPublishIssue(readyAsset({ publicAvailability: "UNAVAILABLE" }), "MODEL", "model", options);
  const stale = getAssetPublishIssue(readyAsset({ lastPublicVerifiedAt: new Date("2026-07-21T09:00:00.000Z") }), "MODEL", "model", options);

  assert.deepEqual({ code: unknown.code, field: unknown.field, availability: unknown.availability }, {
    code: "PUBLIC_ASSET_UNKNOWN", field: "modelAssetId", availability: "UNKNOWN",
  });
  assert.equal(unavailable.code, "PUBLIC_ASSET_UNAVAILABLE");
  assert.equal(stale.code, "PUBLIC_ASSET_STALE");
  assert.equal(stale.lastVerifiedAt.toISOString(), "2026-07-21T09:00:00.000Z");
});

test("public availability remains warning-only while enforcement is disabled", () => {
  assert.equal(getAssetPublishIssue(readyAsset({ publicAvailability: "UNAVAILABLE" }), "MODEL", "model", {
    enforcePublic: false,
    now: NOW,
  }), null);
});

test("publish preflight skips fresh assets and refreshes stale assets outside the transaction", async () => {
  const assets = [
    { id: "fresh", key: "models/fresh.glb", sizeBytes: 12n, mimeType: "model/gltf-binary", ...readyAsset() },
    { id: "stale", key: "models/stale.glb", sizeBytes: 12n, mimeType: "model/gltf-binary", ...readyAsset({ lastPublicVerifiedAt: new Date(0) }) },
  ];
  const updates = [];
  const client = {
    asset: {
      findMany: async () => assets,
      update: async (input) => { updates.push(input); return input; },
    },
  };
  const calls = [];

  const result = await refreshPublicVerificationForAssets([{ assetId: "fresh" }, { assetId: "stale" }], client, {
    now: NOW,
    maxAgeMs: 10 * 60 * 1000,
    resolvePublicUrl: (key) => `https://assets.test/${key}`,
    fetchImpl: async (url) => {
      calls.push(url);
      return { ok: true, status: 200, headers: { get: (name) => ({
        "content-length": "12", "content-type": "model/gltf-binary", etag: '"etag-stale"',
      })[name.toLowerCase()] ?? null } };
    },
  });

  assert.deepEqual(calls, ["https://assets.test/models/stale.glb"]);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].where.id, "stale");
  assert.deepEqual(result, { checked: 1, skipped: 1, unavailable: 0 });
});
