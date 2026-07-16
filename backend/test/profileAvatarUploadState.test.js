import assert from "node:assert/strict";
import test from "node:test";
import {
  PROFILE_AVATAR_STAGING_CLEANUP_AGE_MS,
  PROFILE_AVATAR_UPLOAD_TTL_MS,
  assertProfileAvatarUploadTransition,
  canTransitionProfileAvatarUpload,
} from "../src/lib/profileAvatarUploadState.js";

test("avatar upload state machine permits only the locked transitions", () => {
  const allowed = [
    ["PENDING", "PROCESSING"],
    ["PENDING", "EXPIRED"],
    ["PENDING", "CANCELED"],
    ["PROCESSING", "COMPLETED"],
    ["PROCESSING", "FAILED"],
  ];
  for (const [from, to] of allowed) assert.equal(canTransitionProfileAvatarUpload(from, to), true);

  const states = ["PENDING", "PROCESSING", "COMPLETED", "FAILED", "EXPIRED", "CANCELED"];
  for (const from of states) {
    for (const to of states) {
      if (!allowed.some(([left, right]) => left === from && right === to)) {
        assert.equal(canTransitionProfileAvatarUpload(from, to), false, `${from} -> ${to}`);
      }
    }
  }
  assert.throws(() => assertProfileAvatarUploadTransition("FAILED", "PROCESSING"));
});

test("avatar upload timing constants match the storage contract", () => {
  assert.equal(PROFILE_AVATAR_UPLOAD_TTL_MS, 15 * 60 * 1000);
  assert.equal(PROFILE_AVATAR_STAGING_CLEANUP_AGE_MS, 24 * 60 * 60 * 1000);
});
