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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("loadAdminProductsPage", () => {
  test("rejects a malformed paginated response instead of rendering an empty catalog", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse([])));
    const { loadAdminProductsPage } = await import("../../src/admin/adminApi.js");

    await expect(loadAdminProductsPage(undefined, { limit: 20, offset: 0 })).rejects.toThrow(
      "product catalog",
    );
  });

  test("sends the missing-preview filter to the paginated admin endpoint", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [], total: 0, limit: 20, offset: 0 })));
    const { loadAdminProductsPage } = await import("../../src/admin/adminApi.js");

    await loadAdminProductsPage(undefined, { limit: 20, offset: 0, missingPreview: true });

    expect(fetch).toHaveBeenCalledWith(
      "https://api.example/api/admin/products?missingPreview=true&limit=20&offset=0",
      expect.any(Object),
    );
  });
});

describe("loadAdminShowrooms", () => {
  test("rejects a malformed envelope instead of treating it as an empty showroom list", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse([])));
    const { loadAdminShowrooms } = await import("../../src/admin/adminApi.js");

    await expect(loadAdminShowrooms(undefined, { limit: 20, offset: 0 })).rejects.toThrow("Admin list response");
  });

  test("sends the missing-preview filter to the paginated admin endpoint", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ data: [], total: 0, limit: 20, offset: 0 })));
    const { loadAdminShowrooms } = await import("../../src/admin/adminApi.js");

    await loadAdminShowrooms(undefined, { limit: 20, offset: 0, missingPreview: true });

    expect(fetch).toHaveBeenCalledWith(
      "https://api.example/api/admin/showrooms?missingPreview=true&limit=20&offset=0",
      expect.any(Object),
    );
  });
});

describe("other admin catalog endpoints", () => {
  test("reject malformed asset and environment envelopes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse([])));
    const { loadAdminAssetsPage, loadAdminEnvironments } = await import("../../src/admin/adminApi.js");

    await expect(loadAdminAssetsPage(undefined, { limit: 20, offset: 0 })).rejects.toThrow("Admin list response");
    await expect(loadAdminEnvironments(undefined, { limit: 20, offset: 0 })).rejects.toThrow("Admin list response");
  });
});
