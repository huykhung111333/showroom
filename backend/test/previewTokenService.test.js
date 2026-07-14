import assert from "node:assert/strict";
import { test } from "node:test";
import {
  resolvePreviewTokenTtlDays,
  createPreviewToken,
  isPreviewTokenExpired,
} from "../src/lib/previewTokenService.js";

const DAY_MS = 24 * 60 * 60 * 1000;

test("resolvePreviewTokenTtlDays parses strictly with default/min/max", () => {
  assert.equal(resolvePreviewTokenTtlDays(undefined), 7, "missing → default");
  assert.equal(resolvePreviewTokenTtlDays(""), 7, "blank → default");
  assert.equal(resolvePreviewTokenTtlDays("14"), 14, "valid integer honored");
  assert.equal(resolvePreviewTokenTtlDays("0"), 7, "0 → default (never an infinite TTL)");
  assert.equal(resolvePreviewTokenTtlDays("-3"), 7, "negative → default");
  assert.equal(resolvePreviewTokenTtlDays("abc"), 7, "non-numeric → default");
  assert.equal(resolvePreviewTokenTtlDays("1"), 1, "min honored");
  assert.equal(resolvePreviewTokenTtlDays("100000"), 90, "clamped to max");

  // Strict integer parsing: reject anything that is not a whole base-10 integer,
  // instead of letting parseInt read a prefix.
  assert.equal(resolvePreviewTokenTtlDays("9days"), 7, "trailing text → default (7), NOT the prefix 9");
  assert.equal(resolvePreviewTokenTtlDays("1e2"), 7, "scientific notation → default, NOT 100 or 1");
  assert.equal(resolvePreviewTokenTtlDays("1.5"), 7, "decimal → default, NOT 1");
  assert.equal(resolvePreviewTokenTtlDays(" 14 "), 14, "surrounding whitespace is trimmed");
  assert.equal(resolvePreviewTokenTtlDays("0x10"), 7, "hex → default");
});

test("createPreviewToken returns an opaque token and a future expiry", () => {
  const now = new Date("2026-07-13T00:00:00Z");
  const { previewToken, previewTokenExpiresAt } = createPreviewToken(now, 7);
  assert.equal(typeof previewToken, "string");
  assert.ok(previewToken.length >= 16, "token is unguessable-length");
  assert.equal(previewTokenExpiresAt.getTime(), now.getTime() + 7 * DAY_MS);
});

test("isPreviewTokenExpired is fail-closed on null and boundary-correct", () => {
  const now = new Date("2026-07-13T00:00:00Z");
  assert.equal(isPreviewTokenExpired(null, now), true, "null expiry is treated as expired");
  assert.equal(isPreviewTokenExpired(undefined, now), true);
  assert.equal(isPreviewTokenExpired(new Date(now.getTime() - 1), now), true, "past → expired");
  assert.equal(isPreviewTokenExpired(new Date(now.getTime()), now), true, "exact boundary → expired");
  assert.equal(isPreviewTokenExpired(new Date(now.getTime() + 1000), now), false, "future → valid");
});
