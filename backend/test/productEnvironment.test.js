import assert from "node:assert/strict";
import test from "node:test";
import { normalizeProductEnvironmentConfig, resolveProductEnvironmentConfig } from "../src/lib/productEnvironmentService.js";

test("normalizes legacy id without persisting resolved delivery fields", () => {
  assert.deepEqual(normalizeProductEnvironmentConfig({
    id: "studio-hdr",
    hdrPublicUrl: "https://stale.test/file.hdr",
    hdrAssetId: "stale",
    showBackground: true,
  }), {
    environmentId: "studio-hdr",
    showBackground: true,
  });
});

test("resolves Product HDR from the Environment catalog asset", async () => {
  const client = { environment: { findUnique: async () => ({
    id: "studio-hdr",
    name: "Studio",
    status: "PUBLIC",
    hdrAssetId: "hdr-1",
    hdrAsset: { id: "hdr-1", key: "environments/studio.hdr", kind: "HDR", status: "READY", publicAvailability: "AVAILABLE" },
  }) } };
  const resolved = await resolveProductEnvironmentConfig(null, { id: "studio-hdr", intensity: 0.8 }, {
    client,
    resolvePublicUrl: (key) => `https://assets.test/${key}`,
  });

  assert.equal(resolved.environmentId, "studio-hdr");
  assert.equal(resolved.id, "studio-hdr");
  assert.equal(resolved.hdrAssetId, "hdr-1");
  assert.equal(resolved.hdrPublicUrl, "https://assets.test/environments/studio.hdr");
  assert.equal(resolved.hdrReady, true);
  assert.equal(resolved.warningCode, null);
});

test("missing and unavailable environments degrade without exposing a URL", async () => {
  const missing = await resolveProductEnvironmentConfig(null, { environmentId: "gone" }, {
    client: { environment: { findUnique: async () => null } },
    resolvePublicUrl: () => "https://should-not-be-used.test",
  });
  assert.equal(missing.hdrReady, false);
  assert.equal(missing.warningCode, "ENVIRONMENT_NOT_FOUND");

  const unavailable = await resolveProductEnvironmentConfig(null, { environmentId: "broken" }, {
    client: { environment: { findUnique: async () => ({
      id: "broken", status: "PUBLIC", hdrAssetId: "hdr-bad",
      hdrAsset: { id: "hdr-bad", key: "environments/broken.hdr", kind: "HDR", status: "READY", publicAvailability: "UNAVAILABLE" },
    }) } },
    resolvePublicUrl: () => "https://should-not-be-used.test",
  });
  assert.equal(unavailable.hdrPublicUrl, null);
  assert.equal(unavailable.warningCode, "PUBLIC_ASSET_UNAVAILABLE");
});
