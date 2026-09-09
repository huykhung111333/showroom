import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { normalizeReturnPath } from "../src/lib/googleOAuthService.js";

describe("Google OAuth return path", () => {
  it("uses the same canonical public and account destinations", () => {
    assert.equal(normalizeReturnPath("/products?q=chair&page=2"), "/products?q=chair&page=2");
    assert.equal(normalizeReturnPath("/showrooms/room-1?product=placement-1"), "/showrooms/room-1?product=placement-1");
    assert.equal(normalizeReturnPath("/account/security"), "/account/security");
  });

  it("rejects open redirects and sensitive destinations", () => {
    for (const value of ["https://example.com", "//example.com", "/admin", "/products?preview=x", "/account/reset-password?token=x"]) {
      assert.equal(normalizeReturnPath(value), "/account", value);
    }
  });
});
