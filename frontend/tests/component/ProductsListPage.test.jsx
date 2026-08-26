// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import i18next from "../../src/i18n/index.js";

const adminApi = vi.hoisted(() => ({
  archiveProduct: vi.fn(),
  createProductDraft: vi.fn(),
  loadAdminProductsPage: vi.fn(),
  patchProductDraft: vi.fn(),
  publishProduct: vi.fn(),
  unpublishProduct: vi.fn(),
}));

vi.mock("../../src/admin/adminApi", () => adminApi);

const { ProductListPage } = await import("../../src/admin/ProductsPage.jsx");
const { clearAdminListCache } = await import("../../src/admin/primitives/adminListCache.js");

const product = {
  id: "chair",
  name: "Modern Chair",
  description: "",
  modelKey: "models/chair.glb",
  modelUrl: null,
  modelAsset: null,
  thumbnailUrl: null,
  status: "DRAFT",
  createdAt: "2026-08-01T00:00:00.000Z",
  updatedAt: "2026-08-01T00:00:00.000Z",
  publishedAt: null,
  canWrite: true,
  canPublish: true,
  draftRevision: 1,
};

beforeEach(async () => {
  clearAdminListCache();
  localStorage.clear();
  await i18next.changeLanguage("en");
  Object.values(adminApi).forEach((mock) => mock.mockReset());
  adminApi.loadAdminProductsPage.mockResolvedValue({ data: [product], total: 1 });
});

afterEach(() => {
  cleanup();
  clearAdminListCache();
  vi.restoreAllMocks();
});

describe("ProductListPage draft creation", () => {
  test("renders the previous route response before revalidating it in the background", async () => {
    const first = render(<ProductListPage adminApiKey={null} cacheScope="staff-a" search="" onNavigate={vi.fn()} />);
    await screen.findByText("Modern Chair");
    first.unmount();
    adminApi.loadAdminProductsPage.mockClear();

    render(<ProductListPage adminApiKey={null} cacheScope="staff-a" search="" onNavigate={vi.fn()} />);

    expect(screen.getByText("Modern Chair")).toBeTruthy();
    expect(screen.queryByText("Loading products")).toBeNull();
    await waitFor(() => expect(adminApi.loadAdminProductsPage).toHaveBeenCalledTimes(1));
  });

  test("keeps status in a closed filter area until the operator opens it", async () => {
    render(<ProductListPage adminApiKey={null} search="" onNavigate={vi.fn()} />);

    await screen.findByText("Modern Chair");
    const filterToggle = screen.getByRole("button", { name: "Filters" });
    expect(filterToggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("Status")).toBeNull();

    fireEvent.click(filterToggle);
    expect(filterToggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByLabelText("Status")).toBeTruthy();
  });

  test("turns the missing-preview count into a server-backed filter", async () => {
    const onNavigate = vi.fn();
    render(<ProductListPage adminApiKey={null} search="" onNavigate={onNavigate} />);

    await screen.findByText("Modern Chair");
    fireEvent.click(screen.getByRole("button", { name: "Show products missing previews" }));

    expect(onNavigate).toHaveBeenCalledWith("/admin/products?missingPreview=true");
  });

  test("keeps the create dialog open and shows its own error when creation fails", async () => {
    adminApi.createProductDraft.mockRejectedValue(new Error("Draft creation failed"));
    render(<ProductListPage adminApiKey={null} search="" onNavigate={vi.fn()} />);

    await screen.findByText("Modern Chair");
    fireEvent.click(screen.getByRole("button", { name: "Create Product Draft" }));

    const dialog = screen.getByRole("dialog", { name: "Create Product Draft" });
    fireEvent.change(screen.getByLabelText("Product name"), { target: { value: "New chair" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Draft" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Draft creation failed");
    expect(document.body.contains(dialog)).toBe(true);
    expect(screen.queryByRole("button", { name: "Retry products" })).toBeNull();
  });
});
