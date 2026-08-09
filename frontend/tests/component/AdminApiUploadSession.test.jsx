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

const payload = {
  key: "models/chair.glb",
  kind: "MODEL",
  filename: "chair.glb",
  declaredSizeBytes: 12,
  declaredContentType: "model/gltf-binary",
};

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_API_BASE_URL", "https://api.example");
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe("AssetUploadSession API compatibility", () => {
  test("reuses an idempotency key until complete and exposes no provisional Asset id", async () => {
    const uploadId = "f7c531fc-0ec2-4f04-809f-774f6f3498fd";
    const idempotencyKey = "cd4b3ed6-f984-4a34-ab6d-bffa7726893d";
    vi.stubGlobal("crypto", { randomUUID: vi.fn(() => idempotencyKey) });
    const sessionResponse = {
      uploadId,
      status: "UPLOADING",
      asset: null,
      upload: { method: "PUT", url: "https://upload.example/staging", headers: {} },
    };
    const readyAsset = { id: "asset-ready-1", key: "models/chair-unique.glb", kind: "MODEL", status: "READY" };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(sessionResponse, 201))
      .mockResolvedValueOnce(jsonResponse(sessionResponse, 200))
      .mockResolvedValueOnce(jsonResponse({ ...sessionResponse, status: "COMPLETED", asset: readyAsset }));
    vi.stubGlobal("fetch", fetchMock);
    const { completeUpload, createUpload } = await import("../../src/admin/adminApi.js");

    const first = await createUpload(payload, "legacy-test-token");
    const replay = await createUpload(payload, "legacy-test-token");
    expect(first.asset.id).toBe(`upload-session:${uploadId}`);
    expect(replay.asset.id).toBe(first.asset.id);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).idempotencyKey).toBe(idempotencyKey);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).idempotencyKey).toBe(idempotencyKey);

    await expect(completeUpload(first.asset.id, "legacy-test-token")).resolves.toEqual(readyAsset);
    expect(fetchMock.mock.calls[2][0]).toBe(`https://api.example/api/admin/uploads/sessions/${uploadId}/complete`);
    expect(sessionStorage.getItem("showroom.asset-upload-sessions.v1")).toBe("{}");
  });
});
