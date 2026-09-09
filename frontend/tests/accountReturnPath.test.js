import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalizeReturnTo, withReturnTo } from "../src/account/returnPath.js";

describe("customer returnTo", () => {
  it("keeps only canonical public and account destinations", () => {
    assert.equal(normalizeReturnTo("/products?q=chair&page=2"), "/products?q=chair&page=2");
    assert.equal(normalizeReturnTo("/showrooms/room-1?product=placement-1"), "/showrooms/room-1?product=placement-1");
    assert.equal(normalizeReturnTo("/account/security"), "/account/security");
  });

  it("falls back for external, admin, preview and sensitive query destinations", () => {
    for (const value of [
      "https://example.com/account",
      "//example.com/account",
      "/admin",
      "/products/desk?preview=token",
      "/account/login?token=secret",
      "/products?returnTo=%2Fadmin",
    ]) {
      assert.equal(normalizeReturnTo(value), "/account", value);
    }
  });
});

it("carries a valid returnTo through full-page account links only", () => {
  assert.equal(withReturnTo("/account/login", "/products/chair"), "/account/login?returnTo=%2Fproducts%2Fchair");
  assert.equal(withReturnTo("/account/register", "/account"), "/account/register");
  assert.equal(withReturnTo("/account/login", "https://example.com"), "/account/login");
});
