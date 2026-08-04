// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

function jsonResponse(body) {
  return {
    ok: true,
    status: 200,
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

describe("validateAllAssets", () => {
  test("continues the same persistent run until its snapshot is complete", async () => {
    const first = {
      runId: "1ddf03be-5e86-4e2a-8018-d25007d38dd0",
      complete: false,
      total: 75,
      processed: 50,
      batchLimit: 50,
      batch: { processed: 50 },
    };
    const complete = {
      ...first,
      complete: true,
      processed: 75,
      batch: { processed: 25 },
    };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(first))
      .mockResolvedValueOnce(jsonResponse(complete));
    vi.stubGlobal("fetch", fetchMock);
    const onProgress = vi.fn();
    const { validateAllAssets } = await import("../../src/admin/adminApi.js");

    await expect(validateAllAssets("legacy-test-token", { onProgress })).resolves.toEqual(complete);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({});
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ runId: first.runId });
    expect(onProgress).toHaveBeenNthCalledWith(1, first);
    expect(onProgress).toHaveBeenNthCalledWith(2, complete);
  });

  test("keeps compatibility with the previous one-shot response", async () => {
    const legacy = { limit: 50, validated: [] };
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(legacy));
    vi.stubGlobal("fetch", fetchMock);
    const { validateAllAssets } = await import("../../src/admin/adminApi.js");

    await expect(validateAllAssets("legacy-test-token")).resolves.toEqual(legacy);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
