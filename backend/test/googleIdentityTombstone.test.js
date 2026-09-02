import assert from "node:assert/strict";
import { test } from "node:test";

import { assertGoogleSubjectAvailable, hashGoogleSubject } from "../src/lib/googleIdentityTombstoneService.js";

const config = { tombstoneSecret: "a-different-long-server-only-tombstone-signing-secret" };

test("Google subject tombstones retain only deterministic HMAC output and block until expiry", async () => {
  const hash = hashGoogleSubject("immutable-google-subject", config.tombstoneSecret);
  assert.notEqual(hash, "immutable-google-subject");
  assert.match(hash, /^[A-Za-z0-9_-]+$/);

  const db = {
    closedGoogleIdentityTombstone: {
      deleteMany: async () => {},
      findFirst: async () => ({ expiresAt: new Date("2030-01-01T00:00:00.000Z") }),
    },
  };
  await assert.rejects(
    assertGoogleSubjectAvailable("immutable-google-subject", config, db, new Date("2029-01-01T00:00:00.000Z")),
    /recently closed/,
  );
});

test("Google subject tombstones survive a current/previous secret rotation window", async () => {
  const config = {
    tombstoneKeys: [
      { keyVersion: "2026-09", secret: "current-long-server-only-tombstone-secret" },
      { keyVersion: "2026-08", secret: "previous-long-server-only-tombstone-secret" },
    ],
  };
  let where;
  const db = {
    closedGoogleIdentityTombstone: {
      deleteMany: async () => {},
      findFirst: async ({ where: value }) => { where = value; return { expiresAt: new Date("2030-01-01T00:00:00.000Z") }; },
    },
  };
  await assert.rejects(assertGoogleSubjectAvailable("immutable-google-subject", config, db), /recently closed/);
  assert.equal(where.OR.length, 2);
  assert.deepEqual(where.OR.map((item) => item.keyVersion), ["2026-09", "2026-08"]);
});
