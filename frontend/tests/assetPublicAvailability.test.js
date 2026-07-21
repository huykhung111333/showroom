import assert from "node:assert/strict";
import test from "node:test";
import { getAssetPublicAvailabilityState } from "../src/admin/assetPublicAvailability.js";

test("asset availability distinguishes unknown, unavailable, fresh and stale", () => {
  const now = new Date("2026-07-21T12:00:00Z");
  assert.equal(getAssetPublicAvailabilityState({}, now).kind, "unknown");
  assert.equal(getAssetPublicAvailabilityState({ publicAvailability: "UNAVAILABLE" }, now).kind, "unavailable");
  assert.equal(getAssetPublicAvailabilityState({ publicAvailability: "AVAILABLE", lastPublicVerifiedAt: "2026-07-21T11:59:00Z" }, now).kind, "available");
  assert.equal(getAssetPublicAvailabilityState({ publicAvailability: "AVAILABLE", lastPublicVerifiedAt: "2026-07-21T11:00:00Z" }, now).kind, "stale");
});
