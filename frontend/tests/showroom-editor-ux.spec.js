import { expect, test } from "@playwright/test";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const headers = { "x-admin-api-key": "test-admin-key" };

test("showroom editor empty state routes to the asset library", async ({ page }) => {
  const showroom = await createShowroom(page, `UX Empty ${Date.now()}`);
  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expect(page.getByText("Start building your showroom")).toBeVisible();
    await expect(page.getByLabel("FPS")).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Browse assets" }).click();
    await expect(page.getByRole("region", { name: "Upload local model" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open Asset Upload" })).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("button", { name: /Drop a local 3D model/ })).toHaveAttribute("aria-disabled", "true");
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("scene rows, action menu, search, sections and locked transform stay compact", async ({ page }) => {
  const showroom = await createShowroom(page, `UX Populated ${Date.now()}`);
  const assetsResponse = await page.request.get(`${API_BASE_URL}/api/admin/assets?kind=MODEL&status=READY`, { headers });
  expect(assetsResponse.ok()).toBe(true);
  const assets = await assetsResponse.json();
  const asset = assets[0];
  const placements = Array.from({ length: 5 }, (_, index) => ({
    id: `ux-placement-${index}`,
    localId: `ux-placement-${index}`,
    assetId: asset.id,
    linkedProductId: null,
    instanceLabel: index === 0
      ? "A very long decorative placement label that must never cover row actions"
      : `Placement ${index + 1}`,
    position: [index, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    isInteractive: index !== 0,
    editorLocked: index === 0,
  }));
  const saved = await page.request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
    headers,
    data: {
      version: showroom.draft.version,
      config: { ...showroom.draft.configSnapshot, placements },
    },
  });
  expect(saved.ok()).toBe(true);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    const search = page.getByRole("searchbox", { name: "Search placements" });
    await expect(search).toBeVisible();
    await search.fill("Placement 5");
    await expect(page.locator(".v2-tree-row")).toHaveCount(1);
    await search.fill("");

    const lockedRow = page.locator(".v2-tree-row", { hasText: "A very long decorative" });
    await expect(lockedRow).toBeVisible();
    const rowLayout = await lockedRow.evaluate((row) => {
      const select = row.querySelector(".v2-tree-select").getBoundingClientRect();
      const firstAction = row.querySelector("button[aria-label='Toggle placement visibility']").getBoundingClientRect();
      return { selectRight: select.right, firstActionLeft: firstAction.left };
    });
    expect(rowLayout.selectRight).toBeLessThanOrEqual(rowLayout.firstActionLeft);
    await expect(lockedRow.getByRole("button", { name: /More actions/ })).toBeVisible();
    await lockedRow.getByRole("button", { name: /More actions/ }).click();
    await expect(page.getByRole("menuitem", { name: "Duplicate" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Duplicate" })).not.toBeVisible();

    await lockedRow.locator(".v2-tree-select").click();
    await expect(page.getByRole("button", { name: "Unlock transform" })).toBeVisible();
    await expect(page.locator(".v2-locked-transform input[type=number]")).toHaveCount(0);
    await expect(page.getByText("Product link", { exact: true })).not.toBeVisible();

    const identity = page.getByRole("button", { name: /Identity & role/ });
    await expect(identity).toHaveAttribute("aria-expanded", "true");
    await identity.click();
    await expect(identity).toHaveAttribute("aria-expanded", "false");
    await page.locator(".v2-tree-row", { hasText: "Placement 2" }).locator(".v2-tree-select").click();
    await expect(page.getByRole("button", { name: /Identity & role/ })).toHaveAttribute("aria-expanded", "false");

    const placementTwo = page.locator(".v2-tree-row", { hasText: "Placement 2" });
    await placementTwo.getByRole("button", { name: /More actions/ }).click();
    await page.getByRole("menuitem", { name: "Duplicate" }).click();
    await expect(page.locator(".v2-tree-row")).toHaveCount(6);
    const duplicate = page.locator(".v2-tree-row", { hasText: "Placement 2 copy" });
    await duplicate.getByRole("button", { name: /More actions/ }).click();
    await page.getByRole("menuitem", { name: "Remove" }).click();
    await expect(page.locator(".v2-tree-row")).toHaveCount(5);

    await expect(page.locator(".v2-canvas-hint")).toBeVisible();
    expect(await page.locator(".v2-canvas-hint").evaluate((element) => getComputedStyle(element).pointerEvents)).toBe("none");
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

async function createShowroom(page, name) {
  const response = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name },
  });
  expect(response.ok()).toBe(true);
  return response.json();
}

async function deleteShowroom(page, showroomId) {
  await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroomId}`, { headers });
}

async function openAdmin(page, path) {
  await page.goto(path);
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-key-screen").waitFor({ state: "hidden", timeout: 10_000 });
}
