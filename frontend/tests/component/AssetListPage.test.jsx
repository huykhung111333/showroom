// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import i18next from "../../src/i18n/index.js";
import { ToastProvider } from "../../src/admin/AdminCommon.jsx";
import { clearAdminListCache } from "../../src/admin/primitives/adminListCache.js";

const adminApi = vi.hoisted(() => ({
  attachAssetPreviewImage: vi.fn(),
  backfillAssetPreviews: vi.fn(),
  cancelUpload: vi.fn(),
  completeUpload: vi.fn(),
  createAsset: vi.fn(),
  createUpload: vi.fn(),
  loadAdminAsset: vi.fn(),
  loadAdminAssetsPage: vi.fn(),
  loadUploadCapabilities: vi.fn(),
  regenerateAssetPreview: vi.fn(),
  updateAsset: vi.fn(),
  uploadAssetFile: vi.fn(),
  validateAllAssets: vi.fn(),
  validateAsset: vi.fn(),
}));

vi.mock("../../src/admin/adminApi", () => adminApi);

const { AssetCreatePage, AssetListPage } = await import("../../src/admin/AssetPages.jsx");

const asset = {
  id: "asset-1",
  key: "models/chair.glb",
  kind: "MODEL",
  status: "READY",
  sizeBytes: 1024,
  mimeType: "model/gltf-binary",
  lastValidatedAt: "2026-08-01T00:00:00.000Z",
  previewStatus: "MISSING",
  referencedBy: [],
};

beforeEach(async () => {
  clearAdminListCache();
  await i18next.changeLanguage("en");
  Object.values(adminApi).forEach((mock) => mock.mockReset());
  adminApi.loadAdminAssetsPage.mockResolvedValue({ data: [asset], total: 1 });
  adminApi.loadUploadCapabilities.mockResolvedValue({ directUpload: false, provider: "local" });
});

afterEach(() => {
  cleanup();
  clearAdminListCache();
  vi.restoreAllMocks();
});

describe("AssetListPage catalog shell", () => {
  test("reserves the table frame for the initial response", () => {
    adminApi.loadAdminAssetsPage.mockReturnValue(new Promise(() => {}));

    render(<AssetListPage adminApiKey={null} cacheScope="staff-a" search="" onNavigate={vi.fn()} />);

    expect(screen.getByRole("region", { name: "Asset filters" })).toBeTruthy();
    expect(document.querySelectorAll(".admin-catalog-table__loading-row")).toHaveLength(8);
  });

  test("lets an operator dismiss a failed list-load banner", async () => {
    adminApi.loadAdminAssetsPage.mockRejectedValue(new Error("Assets are temporarily unavailable"));

    render(<AssetListPage adminApiKey={null} cacheScope="staff-a" search="" onNavigate={vi.fn()} />);

    expect((await screen.findByRole("alert")).textContent).toContain("Assets are temporarily unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("uses shared URL navigation for filters and sort while retaining compact preview status", async () => {
    const onNavigate = vi.fn();
    render(<AssetListPage adminApiKey={null} search="" onNavigate={onNavigate} />);

    await screen.findByText("chair.glb");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "READY" } });
    expect(onNavigate).toHaveBeenCalledWith("/admin/assets?status=READY");

    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(onNavigate).toHaveBeenCalledWith("/admin/assets?sort=key&order=asc");
    expect(document.querySelector(".admin-assets-preview-badge--compact")).toBeTruthy();
  });

  test("reports legacy assets skipped by the preview fingerprint backfill", async () => {
    adminApi.backfillAssetPreviews.mockResolvedValue({ queued: 3, skipped: 2, skippedMissingFingerprint: 2, limit: 50 });

    render(
      <ToastProvider>
        <AssetListPage adminApiKey={null} cacheScope="staff-a" search="" onNavigate={vi.fn()} />
      </ToastProvider>,
    );

    await screen.findByText("chair.glb");
    fireEvent.click(screen.getAllByRole("button", { name: "More actions" })[0]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Generate missing previews" }));

    expect(await screen.findByText(/2 asset\(s\) need validation before previews can be generated\./)).toBeTruthy();
  });

  test("preserves the canonical list query when an upload editor closes", async () => {
    const onNavigate = vi.fn();
    render(
      <AssetListPage
        adminApiKey={null}
        cacheScope="staff-a"
        search="?status=READY&q=chair&sort=key&order=desc&limit=20&offset=40&view=table"
        routeKind="asset-upload"
        onNavigate={onNavigate}
      />,
    );

    await screen.findByRole("dialog", { name: /upload asset/i });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(onNavigate).toHaveBeenCalledWith(
      "/admin/assets?status=READY&q=chair&sort=key&order=desc&limit=20&offset=40&view=table",
      { replace: true },
    );
  });

  test("preserves the canonical list query when an asset editor closes", async () => {
    const onNavigate = vi.fn();
    adminApi.loadAdminAsset.mockResolvedValue(asset);
    render(
      <AssetListPage
        adminApiKey={null}
        cacheScope="staff-a"
        search="?status=READY&q=chair&sort=key&order=desc&limit=20&offset=40&view=table"
        routeKind="asset-edit"
        assetId="asset-1"
        onNavigate={onNavigate}
      />,
    );

    await screen.findByRole("dialog", { name: /edit asset/i });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(onNavigate).toHaveBeenCalledWith(
      "/admin/assets?status=READY&q=chair&sort=key&order=desc&limit=20&offset=40&view=table",
      { replace: true },
    );
  });

  test("keeps the canonical list query when a legacy create flow opens its editor", async () => {
    const onNavigate = vi.fn();
    adminApi.createAsset.mockResolvedValue({ id: "asset-2" });
    render(
      <AssetCreatePage
        adminApiKey={null}
        listSearch="?status=READY&q=chair&sort=key&order=desc&limit=20&offset=40&view=table"
        onNavigate={onNavigate}
      />,
    );

    fireEvent.change(screen.getByLabelText("Storage key"), { target: { value: "models/table.glb" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Asset" }));

    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith(
      "/admin/assets/asset-2/edit?status=READY&q=chair&sort=key&order=desc&limit=20&offset=40&view=table&message=Created+successfully.",
    ));
  });
});
