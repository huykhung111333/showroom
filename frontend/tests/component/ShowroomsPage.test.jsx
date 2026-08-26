// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import i18next from "../../src/i18n/index.js";

const adminApi = vi.hoisted(() => ({
  createShowroom: vi.fn(),
  deleteShowroom: vi.fn(),
  duplicateShowroom: vi.fn(),
  loadAdminShowrooms: vi.fn(),
  setShowroomStatus: vi.fn(),
}));

vi.mock("../../src/admin/adminApi", () => adminApi);

const { ShowroomsPage } = await import("../../src/admin/ShowroomsPage.jsx");

beforeEach(async () => {
  localStorage.clear();
  await i18next.changeLanguage("en");
  Object.values(adminApi).forEach((mock) => mock.mockReset());
  adminApi.loadAdminShowrooms.mockResolvedValue({
    data: [{
      id: "studio",
      name: "Studio",
      slug: "studio",
      status: "DRAFT",
      spaceType: "INFINITE_STUDIO",
      placements: [],
      updatedAt: "2026-08-01T00:00:00.000Z",
    }],
    total: 1,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ShowroomsPage filters", () => {
  test("keeps showroom filters closed until the operator opens them", async () => {
    render(<ShowroomsPage adminApiKey={null} search="" onNavigate={vi.fn()} />);

    await screen.findByText("Studio");
    expect(screen.getByText("1 showrooms · showing 1–1")).toBeTruthy();
    const filterToggle = screen.getByRole("button", { name: "Filters" });
    expect(filterToggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("Status")).toBeNull();
    expect(screen.queryByLabelText("Space type")).toBeNull();

    fireEvent.click(filterToggle);
    expect(filterToggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByLabelText("Status")).toBeTruthy();
    expect(screen.getByLabelText("Space type")).toBeTruthy();
  });

  test("keeps filters visible for a shared URL that already contains a filter", async () => {
    render(<ShowroomsPage adminApiKey={null} search="?status=DRAFT" onNavigate={vi.fn()} />);

    await screen.findByText("Studio");
    expect(screen.getByRole("button", { name: "Filters" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByLabelText("Status").value).toBe("DRAFT");
  });

  test("uses the list view by default and keeps the selected card view", async () => {
    const onNavigate = vi.fn();
    const { rerender } = render(<ShowroomsPage adminApiKey={null} search="" onNavigate={onNavigate} />);

    await screen.findByText("Studio");
    const tableView = screen.getByRole("button", { name: "List view" });
    expect(tableView.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Card view" }));
    expect(onNavigate).toHaveBeenCalledWith("/admin/showrooms?view=cards");
    rerender(<ShowroomsPage adminApiKey={null} search="?view=cards" onNavigate={onNavigate} />);
    expect(await screen.findByRole("list", { name: "Showrooms, card view" })).toBeTruthy();
  });

  test("shows the showroom thumbnail in both list and card views", async () => {
    adminApi.loadAdminShowrooms.mockResolvedValue({
      data: [{
        id: "studio",
        name: "Studio",
        slug: "studio",
        status: "DRAFT",
        spaceType: "INFINITE_STUDIO",
        thumbnailUrl: "https://example.test/studio.jpg",
        placements: [],
        updatedAt: "2026-08-01T00:00:00.000Z",
      }],
      total: 1,
    });
    const { rerender } = render(<ShowroomsPage adminApiKey={null} search="" onNavigate={vi.fn()} />);

    expect(await screen.findByAltText("Thumbnail for Studio").then((image) => image.getAttribute("src"))).toBe("https://example.test/studio.jpg");

    fireEvent.click(screen.getByRole("button", { name: "Card view" }));
    rerender(<ShowroomsPage adminApiKey={null} search="?view=cards" onNavigate={vi.fn()} />);
    expect(await screen.findByAltText("Thumbnail for Studio")).toBeTruthy();
  });

  test("turns the missing-preview summary into the same server-backed triage action as products", async () => {
    const onNavigate = vi.fn();
    render(<ShowroomsPage adminApiKey={null} search="" onNavigate={onNavigate} />);

    const quickFilter = await screen.findByRole("button", { name: "Show showrooms missing previews" });
    expect(quickFilter.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(quickFilter);
    expect(onNavigate).toHaveBeenCalledWith("/admin/showrooms?missingPreview=true");
  });

  test("keeps the missing-preview checkbox visible for a shared triage URL", async () => {
    render(<ShowroomsPage adminApiKey={null} search="?missingPreview=true" onNavigate={vi.fn()} />);

    await screen.findByText("Studio");
    expect(screen.getByRole("button", { name: "Filters" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByLabelText("Missing preview images").checked).toBe(true);
  });

  test("uses the same compact five-column identity format as the product table", async () => {
    adminApi.loadAdminShowrooms.mockResolvedValue({
      data: [{
        id: "studio",
        name: "Studio",
        slug: "studio",
        status: "PUBLISHED",
        spaceType: "INFINITE_STUDIO",
        placements: [],
        updatedAt: "2026-08-01T00:00:00.000Z",
      }],
      total: 1,
    });
    render(<ShowroomsPage adminApiKey={null} search="" onNavigate={vi.fn()} />);

    await screen.findByText("Studio");
    expect(document.querySelectorAll(".admin-showrooms-table thead th")).toHaveLength(5);
    expect(document.querySelectorAll(".admin-showrooms-table tbody tr")[0].cells).toHaveLength(5);
    expect(document.querySelector(".admin-showrooms-table__slug")).toBeNull();
    expect(document.querySelector(".admin-showrooms-table__public")).toBeNull();
    expect(document.querySelector(".admin-showrooms-table__identity-content")).toBeTruthy();
    expect(screen.getByText("studio").closest(".admin-assets-name-block")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit showroom" }).textContent).toContain("Edit 3D");

    fireEvent.click(screen.getByRole("button", { name: "More actions for Studio" }));
    expect(screen.getByRole("menuitem", { name: "Open published showroom" }).getAttribute("href")).toBe("/showrooms/studio");
  });

  test("uses the shared compact missing-preview treatment in card view", async () => {
    const { rerender } = render(<ShowroomsPage adminApiKey={null} search="" onNavigate={vi.fn()} />);

    await screen.findByText("Studio");
    fireEvent.click(screen.getByRole("button", { name: "Card view" }));
    rerender(<ShowroomsPage adminApiKey={null} search="?view=cards" onNavigate={vi.fn()} />);

    expect((await screen.findByRole("list", { name: "Showrooms, card view" })).querySelector(".admin-list-card--missing-preview")).toBeTruthy();
    expect(document.querySelector(".admin-list-card__preview--empty .admin-showroom-preview")).toBeTruthy();
  });

  test("reserves the table layout while the first showroom response is loading", () => {
    adminApi.loadAdminShowrooms.mockReturnValue(new Promise(() => {}));

    render(<ShowroomsPage adminApiKey={null} search="" onNavigate={vi.fn()} />);

    expect(screen.getByRole("status").textContent).toContain("Loading showrooms");
    expect(document.querySelectorAll(".admin-catalog-table__loading-row")).toHaveLength(8);
  });

  test("distinguishes a zero-result preview filter from an empty showroom catalog", async () => {
    adminApi.loadAdminShowrooms.mockResolvedValue({ data: [], total: 0 });
    render(<ShowroomsPage adminApiKey={null} search="?missingPreview=true" onNavigate={vi.fn()} />);

    expect(await screen.findByText("No showrooms match filters.")).toBeTruthy();
    expect(screen.queryByText("No showrooms yet")).toBeNull();
  });

  test("keeps the create dialog open and shows its own error when creation fails", async () => {
    adminApi.createShowroom.mockRejectedValue(new Error("Showroom creation failed"));
    render(<ShowroomsPage adminApiKey={null} search="" onNavigate={vi.fn()} />);

    await screen.findByText("Studio");
    fireEvent.click(screen.getByRole("button", { name: "New Showroom" }));
    const dialog = screen.getByRole("dialog", { name: "New Showroom" });
    fireEvent.change(screen.getByLabelText("Showroom name"), { target: { value: "Summer Collection" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Showroom" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Showroom creation failed");
    expect(document.body.contains(dialog)).toBe(true);
    expect(screen.queryByRole("button", { name: "Retry showrooms" })).toBeNull();
  });
});
