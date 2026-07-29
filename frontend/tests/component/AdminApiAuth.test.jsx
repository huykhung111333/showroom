// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => JSON.stringify(body),
  };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Admin login CSRF bootstrap", () => {
  test("gets a CSRF token before sending credentials and echoes it in the login header", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ csrfToken: "bootstrap-token" }))
      .mockResolvedValueOnce(jsonResponse({
        user: { email: "admin@example.com" },
        csrfToken: "session-token",
      }));
    vi.stubGlobal("fetch", fetchMock);
    const { loginAdmin } = await import("../../src/admin/adminApi.js");

    await loginAdmin("admin", "secret");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.example/api/admin/auth/csrf");
    expect(fetchMock.mock.calls[0][1].method).toBe("GET");
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.example/api/admin/auth/login");
    expect(fetchMock.mock.calls[1][1].headers["X-CSRF-Token"]).toBe("bootstrap-token");
  });

  test("does not send credentials when CSRF bootstrap fails", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({ message: "Service unavailable" }, 503),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { loginAdmin } = await import("../../src/admin/adminApi.js");

    await expect(loginAdmin("admin", "secret")).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.example/api/admin/auth/csrf");
  });
});
