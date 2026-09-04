// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import i18next from "../../src/i18n/index.js";
import { clearAdminListCache } from "../../src/admin/primitives/adminListCache.js";

const adminApi = vi.hoisted(() => ({
  createEnvironment: vi.fn(),
  loadAdminAssetsPage: vi.fn(),
  loadAdminEnvironment: vi.fn(),
  loadAdminEnvironments: vi.fn(),
  updateEnvironment: vi.fn(),
}));

vi.mock("../../src/admin/adminApi", () => adminApi);

const { EnvironmentListPage } = await import("../../src/admin/EnvironmentPages.jsx");

const environment = {
  id: "studio",
  name: "Studio HDR",
  status: "PUBLIC",
  hdrUrl: "environments/studio.hdr",
  hdrAsset: { key: "environments/studio.hdr" },
  environmentIntensity: 1,
  ambientIntensity: 0.8,
  directionalIntensity: 1.2,
  backgroundBlurriness: 0.35,
  isDefault: true,
};

beforeEach(async () => {
  clearAdminListCache();
  await i18next.changeLanguage("en");
  Object.values(adminApi).forEach((mock) => mock.mockReset());
  adminApi.loadAdminEnvironments.mockResolvedValue({ data: [environment], total: 1 });
  adminApi.loadAdminEnvironment.mockResolvedValue(environment);
});

afterEach(() => {
  cleanup();
  clearAdminListCache();
  vi.restoreAllMocks();
});

describe("EnvironmentListPage catalog shell", () => {
  test("uses the shared admin select styling when filters are opened", async () => {
    render(<EnvironmentListPage adminApiKey={null} search="" onNavigate={vi.fn()} />);

    await screen.findByText("Studio HDR");
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));

    expect(screen.getByLabelText("Default").classList.contains("admin-select")).toBe(true);
    expect(screen.getByLabelText("Status").classList.contains("admin-select")).toBe(true);
  });

  test("reserves the table frame for the initial response", () => {
    adminApi.loadAdminEnvironments.mockReturnValue(new Promise(() => {}));

    render(<EnvironmentListPage adminApiKey={null} cacheScope="staff-a" search="" onNavigate={vi.fn()} />);

    expect(screen.getByRole("region", { name: "Environment filters" })).toBeTruthy();
    expect(document.querySelectorAll(".admin-catalog-table__loading-row")).toHaveLength(8);
  });

  test("normalizes a legacy editor link and keeps the environment card content separated", async () => {
    const onNavigate = vi.fn();
    render(<EnvironmentListPage adminApiKey={null} search="?edit=studio&view=cards" onNavigate={onNavigate} />);

    expect(await screen.findByRole("list", { name: "Environment cards" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Studio HDR" })).toBeTruthy();
    expect(screen.getByText("studio").closest(".admin-environment-card__id")).toBeTruthy();
    expect(onNavigate).toHaveBeenCalledWith("/admin/environments?view=cards&modal=edit&item=studio", { replace: true });
  });

  test("uses table mode by default and preserves a selected card mode in URL navigation", async () => {
    const onNavigate = vi.fn();
    render(<EnvironmentListPage adminApiKey={null} search="" onNavigate={onNavigate} />);

    await screen.findByText("Studio HDR");
    expect(screen.getByRole("button", { name: "Table view" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Card view" }));
    expect(onNavigate).toHaveBeenCalledWith("/admin/environments?view=cards");
  });

  test("distinguishes a zero-result filter from an empty environment catalog", async () => {
    adminApi.loadAdminEnvironments.mockResolvedValue({ data: [], total: 0 });
    render(<EnvironmentListPage adminApiKey={null} search="?status=ARCHIVED" onNavigate={vi.fn()} />);

    expect(await screen.findByText("No environments match filters.")).toBeTruthy();
    expect(screen.queryByText("No environments configured.")).toBeNull();
  });
});
