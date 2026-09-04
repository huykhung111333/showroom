import { expect, test } from "./clean-browser.js";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const headers = { "x-admin-api-key": "test-admin-key" };

// These deliberately snapshot the composed editor, including the WebGL canvas,
// after deterministic local data is installed. Dynamic FPS text is hidden; the
// remaining scene/chrome is a regression guard for the two supported desktops.
test("showroom editor visual regression: compact and populated workspaces", async ({ page }) => {
  // Three fixed-viewport WebGL captures use software rendering in CI. Keep the
  // wider budget local to this visual-regression test rather than slowing the
  // rest of the E2E suite.
  test.setTimeout(240_000);
  const showroom = await createShowroom(page, "Visual regression showroom");
  const placements = Array.from({ length: 3 }, (_, index) => ({
    id: `visual-placement-${index}`,
    localId: `visual-placement-${index}`,
    assetId: null,
    linkedProductId: null,
    instanceLabel: `Visual placement ${index + 1}`,
    position: [index * 1.5, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    isInteractive: false,
    editorLocked: false,
  }));
  const saved = await page.request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
    headers,
    data: { version: showroom.draft.version, config: { ...showroom.draft.configSnapshot, placements } },
  });
  expect(saved.ok()).toBe(true);

  try {
    await page.addInitScript(() => {
      window.localStorage.setItem("showroom.language", "en");
      window.localStorage.removeItem("showroom-editor-layout");
      window.localStorage.removeItem("showroom-editor-canvas-coach-dismissed");
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await signInAndOpen(page, showroom.id);
    await expect(page.locator(".v2-editor-shell")).toBeVisible();
    await expect(page.locator(".v2-tree-row")).toHaveCount(3);
    // R3F Html labels are intentionally camera-distance responsive; hide
    // them here so the visual baseline covers editor chrome and scene layout,
    // rather than sub-pixel WebGL camera timing.
    await page.addStyleTag({ content: ".v2-placement-canvas-badge { visibility: hidden !important; }" });
    await page.locator(".v2-editor-fps").evaluate((element) => { element.style.visibility = "hidden"; });
    await expect(page.locator(".v2-editor-shell")).toHaveScreenshot("showroom-editor-1280x720.png", {
      animations: "disabled",
      maxDiffPixelRatio: 0.01,
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator(".v2-editor-shell")).toHaveScreenshot("showroom-editor-1440x900.png", {
      animations: "disabled",
      maxDiffPixelRatio: 0.01,
    });

    await selectWorkspace(page, "Look");
    await selectLookSection(page, "Lighting");
    await expect(page.getByText("Lighting essentials", { exact: true })).toBeVisible();
    await expect(page.locator(".v2-editor-shell")).toHaveScreenshot("showroom-editor-look-1440x900.png", {
      animations: "disabled",
      maxDiffPixelRatio: 0.01,
    });

  } finally {
    await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
  }
});

async function createShowroom(page, name) {
  const response = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, { headers, data: { name } });
  expect(response.ok()).toBe(true);
  return response.json();
}

async function signInAndOpen(page, showroomId) {
  await page.goto(`/admin/showrooms/${showroomId}/edit`);
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-login-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

async function selectWorkspace(page, name) {
  const tab = page.getByRole("tab", { name, exact: true });
  if (await tab.isVisible()) {
    await tab.click();
    return;
  }
  await page.getByRole("button", { name: /^Workspace:/ }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function selectLookSection(page, name) {
  const tabs = page.getByRole("tablist", { name: "Look sections" });
  if (await tabs.isVisible()) {
    await tabs.getByRole("tab", { name, exact: true }).click();
    return;
  }
  await page.locator(".v2-workspace-compact").getByRole("button", { name: /^Look:/ }).click();
  await page.getByRole("menu", { name: "Look sections" }).getByRole("menuitem", { name, exact: true }).click();
}
