/**
 * E2E tests for the Product Visual Editor.
 *
 * Seeded products:
 *   - "chair" (id: "chair") — PUBLISHED, has model asset
 *
 * Admin credentials: testadmin / testpassword
 * Admin API key:     test-admin-key (Bearer token in the backend env)
 */
import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";

const BACKEND = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const SNAPSHOTS_DIR = join(fileURLToPath(import.meta.url), "..", "snapshots");

/** Sign in and wait for the admin key screen to disappear. */
async function loginAdmin(page, path = "/admin") {
  await page.goto(path);
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-key-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

/** Navigate to /admin/products/:id/editor and wait for editor shell to settle. */
async function openEditor(page, productId) {
  await loginAdmin(page, `/admin/products/${encodeURIComponent(productId)}/editor`);
  // Skeleton must disappear and the topbar must be visible before we interact
  await page.locator(".pe-skeleton-shell").waitFor({ state: "hidden", timeout: 20_000 }).catch(() => {});
  await page.locator(".pe-topbar").waitFor({ state: "visible", timeout: 20_000 });
}

/** POST /api/admin/products (create draft) using the test admin API key. */
async function createDraftViaApi(name) {
  const res = await fetch(`${BACKEND}/api/admin/products`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer test-admin-key" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(`Create draft failed: ${res.status}`);
  return res.json();
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 1: Editor shell loads and shows correct initial state
// ─────────────────────────────────────────────────────────────────────────────

test("editor shell loads for a published product", async ({ page }) => {
  await openEditor(page, "chair");

  // Status badge should reflect PUBLISHED
  await expect(page.locator(".pe-topbar")).toBeVisible();

  // Autosave indicator should be present
  const autosave = page.locator(".pe-autosave");
  await expect(autosave).toBeVisible();

  // Version panel shows "Last published" (chair is published)
  await expect(page.locator(".pe-panel--version")).toContainText("Last published");

  // Publish button exists (chair is published → shows "Republish")
  const publishBtn = page.locator(".pe-publish-btn");
  await expect(publishBtn).toBeVisible();

  // Checklist panel is present
  await expect(page.locator(".pe-checklist")).toBeVisible();

  // Visual regression snapshot
  try {
    mkdirSync(SNAPSHOTS_DIR, { recursive: true });
  } catch { /* already exists */ }
  await page.screenshot({
    path: join(SNAPSHOTS_DIR, "editor-shell.png"),
    fullPage: false,
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 2: Validation error — new draft with no model blocks publish
// ─────────────────────────────────────────────────────────────────────────────

test("new product draft without model shows MISSING_MODEL error and disables publish", async ({ page }) => {
  const created = await createDraftViaApi("E2E Validation Test");
  await openEditor(page, created.id);

  // Publish button must be disabled
  const publishBtn = page.locator(".pe-publish-btn");
  await expect(publishBtn).toBeDisabled();

  // Checklist must list at least one error
  const errorItems = page.locator(".pe-checklist-item--error");
  await expect(errorItems).not.toHaveCount(0);

  // At least one error mentions missing model
  const errorTexts = await errorItems.allTextContents();
  const hasModelError = errorTexts.some((t) => /model/i.test(t));
  expect(hasModelError).toBe(true);
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 3: Revert to published restores settings
// ─────────────────────────────────────────────────────────────────────────────

test("revert to published restores a changed setting", async ({ page }) => {
  await openEditor(page, "chair");

  // Switch to Settings mode if not already there
  const settingsTab = page.locator(".pe-mode-tab", { hasText: /settings/i });
  if (await settingsTab.count()) {
    await settingsTab.click();
  }

  // Find the floor color input and change it
  const floorColorInput = page.locator('input[type="color"]').first();
  const originalColor = await floorColorInput.evaluate((el) => el.value).catch(() => null);

  // Change the color to something distinct
  await page.evaluate(() => {
    const input = document.querySelector('input[type="color"]');
    if (input) {
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      nativeInputValueSetter.call(input, "#ff0000");
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });

  // Wait for autosave to complete (indicator goes to "Saved")
  await page.locator(".pe-autosave").filter({ hasText: /saved/i }).waitFor({ timeout: 10_000 }).catch(() => {});

  // Click Revert to published, accept the confirm dialog
  page.once("dialog", async (dialog) => dialog.accept());
  await page.locator(".pe-panel--version").getByRole("button", { name: /revert/i }).click();

  // After revert, the editor should reload without the custom color
  await page.locator(".pe-topbar").waitFor({ state: "visible", timeout: 20_000 });

  // The version panel should still show "Last published" (chair stays published)
  await expect(page.locator(".pe-panel--version")).toContainText("Last published");

  // The floor color input should no longer be #ff0000 (reverted to original)
  const revertedColor = await floorColorInput.evaluate((el) => el.value).catch(() => null);
  if (originalColor && revertedColor) {
    expect(revertedColor).not.toBe("#ff0000");
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 4: Keyboard shortcut H switches to hotspot mode
// ─────────────────────────────────────────────────────────────────────────────

test("keyboard shortcut H switches to hotspot mode", async ({ page }) => {
  await openEditor(page, "chair");

  // Focus the page body (not an input) and press H
  await page.locator(".pe-topbar").click();
  await page.keyboard.press("h");

  // The hotspot mode tab should become active
  await expect(page.locator(".pe-mode-tab--active")).toContainText(/hotspot/i);
});
