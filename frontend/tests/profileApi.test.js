import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createProfileApi } from "../src/account/profileApi.js";

describe("profile API", () => {
  it("loads the owner profile with cookie credentials", async () => {
    const requests = [];
    const api = createProfileApi({
      baseUrl: "https://api.example",
      fetchImpl: async (url, options) => {
        requests.push({ url, options });
        return jsonResponse({ user: { email: "person@example.com" }, profile: { locale: "vi" } });
      },
    });

    const result = await api.loadProfile();

    assert.equal(result.user.email, "person@example.com");
    assert.equal(requests[0].url, "https://api.example/api/profile");
    assert.equal(requests[0].options.credentials, "include");
  });

  it("PATCHes only allowlisted profile fields and echoes CSRF", async () => {
    let request;
    const api = createProfileApi({
      baseUrl: "https://api.example",
      csrfTokenProvider: () => "csrf-profile",
      fetchImpl: async (url, options) => {
        request = { url, options };
        return jsonResponse({ user: { displayName: "An" }, profile: { locale: "en" } });
      },
    });

    await api.updateProfile({
      displayName: "An",
      locale: "en",
      theme: "dark",
      timezone: "Asia/Ho_Chi_Minh",
      isHistoryEnabled: false,
      email: "attacker@example.com",
      accountType: "STAFF",
      role: "SYSTEM_ADMIN",
    });

    assert.equal(request.options.method, "PATCH");
    assert.equal(request.options.headers["X-CSRF-Token"], "csrf-profile");
    assert.deepEqual(JSON.parse(request.options.body), {
      displayName: "An",
      locale: "en",
      theme: "dark",
      timezone: "Asia/Ho_Chi_Minh",
      isHistoryEnabled: false,
    });
  });

  it("preserves sanitized validation details and request id on errors", async () => {
    const api = createProfileApi({
      baseUrl: "https://api.example",
      fetchImpl: async () => jsonResponse({
        message: "Invalid profile",
        details: { fieldErrors: { timezone: ["Invalid timezone"] } },
        requestId: "req-profile",
      }, 400),
    });

    await assert.rejects(api.updateProfile({ timezone: "Mars/Olympus" }), (error) => {
      assert.equal(error.status, 400);
      assert.equal(error.requestId, "req-profile");
      assert.equal(error.details.fieldErrors.timezone[0], "Invalid timezone");
      return true;
    });
  });

  it("lists and revokes owner sessions through the shared credentialed client", async () => {
    const requests = [];
    const api = createProfileApi({
      baseUrl: "https://api.example",
      csrfTokenProvider: () => "csrf-security",
      fetchImpl: async (url, options) => {
        requests.push({ url, options });
        return url.includes("?limit=")
          ? jsonResponse({ data: [{ id: "session-current", isCurrent: true }], pagination: { limit: 20, offset: 0, total: 1 } })
          : { ok: true, status: 204, json: async () => null };
      },
    });

    const result = await api.listSessions({ limit: 20, offset: 0 });
    await api.revokeSession("session/other");
    await api.revokeOtherSessions();

    assert.equal(result.data[0].isCurrent, true);
    assert.equal(requests[0].url, "https://api.example/api/profile/sessions?limit=20&offset=0");
    assert.equal(requests[1].url, "https://api.example/api/profile/sessions/session%2Fother");
    assert.equal(requests[1].options.method, "DELETE");
    assert.equal(requests[1].options.headers["X-CSRF-Token"], "csrf-security");
    assert.equal(requests[2].url, "https://api.example/api/profile/sessions/others");
  });

  it("changes the owner password without retaining it in client state", async () => {
    let request;
    const api = createProfileApi({
      baseUrl: "https://api.example",
      csrfTokenProvider: () => "csrf-password",
      fetchImpl: async (url, options) => {
        request = { url, options };
        return jsonResponse({ user: { id: "user-1" }, profile: { locale: "vi" } });
      },
    });

    const result = await api.changePassword({
      currentPassword: "current-password-123",
      newPassword: "replacement-password-456",
    });

    assert.equal(result.user.id, "user-1");
    assert.equal(request.url, "https://api.example/api/profile/password");
    assert.equal(request.options.method, "PATCH");
    assert.equal(request.options.headers["X-CSRF-Token"], "csrf-password");
    assert.deepEqual(JSON.parse(request.options.body), {
      currentPassword: "current-password-123",
      newPassword: "replacement-password-456",
    });
    assert.equal(Object.hasOwn(api, "currentPassword"), false);
  });
});

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
