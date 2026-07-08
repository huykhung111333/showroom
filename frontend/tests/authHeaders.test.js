import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SESSION_SENTINEL, buildAuthHeaders } from "../src/admin/authHeaders.js";

describe("buildAuthHeaders", () => {
  it("adds the CSRF header on unsafe methods when a token is present", () => {
    const headers = buildAuthHeaders({ method: "POST", csrfToken: "tok" });
    assert.equal(headers["X-CSRF-Token"], "tok");
  });

  it("omits the CSRF header on safe methods", () => {
    const headers = buildAuthHeaders({ method: "GET", csrfToken: "tok" });
    assert.equal("X-CSRF-Token" in headers, false);
  });

  it("omits the CSRF header when there is no token", () => {
    const headers = buildAuthHeaders({ method: "POST" });
    assert.equal("X-CSRF-Token" in headers, false);
  });

  it("does not attach a Bearer token for the session sentinel", () => {
    const headers = buildAuthHeaders({ method: "GET", adminApiKey: SESSION_SENTINEL });
    assert.equal("Authorization" in headers, false);
  });

  it("does not attach a Bearer token for legacy key-like values", () => {
    const headers = buildAuthHeaders({ method: "GET", adminApiKey: "legacy-jwt" });
    assert.equal("Authorization" in headers, false);
  });

  it("sets Content-Type only when there is a body", () => {
    assert.equal(buildAuthHeaders({ method: "POST", hasBody: true })["Content-Type"], "application/json");
    assert.equal("Content-Type" in buildAuthHeaders({ method: "POST" }), false);
  });
});
