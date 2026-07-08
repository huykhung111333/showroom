import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SESSION_SENTINEL,
  buildAuthHeaders,
  readCsrfToken,
} from "../src/admin/authHeaders.js";

describe("readCsrfToken", () => {
  it("extracts the csrf token from a cookie string", () => {
    assert.equal(
      readCsrfToken("showroom_csrf=abc123; other=x"),
      "abc123",
    );
  });
  it("returns null when absent or empty", () => {
    assert.equal(readCsrfToken("other=x"), null);
    assert.equal(readCsrfToken(""), null);
    assert.equal(readCsrfToken(undefined), null);
  });
});

describe("buildAuthHeaders", () => {
  it("adds a CSRF header on unsafe methods when the cookie is present", () => {
    const headers = buildAuthHeaders({
      method: "POST",
      cookieString: "showroom_csrf=tok",
    });
    assert.equal(headers["X-CSRF-Token"], "tok");
  });

  it("omits the CSRF header on safe methods", () => {
    const headers = buildAuthHeaders({ method: "GET", cookieString: "showroom_csrf=tok" });
    assert.equal("X-CSRF-Token" in headers, false);
  });

  it("does not attach a Bearer token for the session sentinel", () => {
    const headers = buildAuthHeaders({ method: "GET", adminApiKey: SESSION_SENTINEL });
    assert.equal("Authorization" in headers, false);
  });

  it("attaches a Bearer token for a real legacy key", () => {
    const headers = buildAuthHeaders({ method: "GET", adminApiKey: "legacy-jwt" });
    assert.equal(headers.Authorization, "Bearer legacy-jwt");
  });

  it("sets Content-Type only when there is a body", () => {
    assert.equal(buildAuthHeaders({ method: "POST", hasBody: true })["Content-Type"], "application/json");
    assert.equal("Content-Type" in buildAuthHeaders({ method: "POST" }), false);
  });
});
