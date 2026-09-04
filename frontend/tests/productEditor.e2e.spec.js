/**
 * E2E tests for the Product Visual Editor.
 *
 * Seeded products:
 *   - "chair" (id: "chair") — PUBLISHED, has model asset
 *
 * Admin credentials: testadmin / testpassword
 * Test setup API key: test-admin-key (`x-admin-api-key`, accepted only in NODE_ENV=test)
 */
import { expect, test } from "./clean-browser.js";
import process from "node:process";

const BACKEND = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;

// Products created here persist in the shared showroom_e2e DB. Track them and
// delete them after this file so a published test product does not leak into
// the public catalog that public-routes.smoke asserts exact counts against.
const createdProductIds = new Set();

test.afterAll(async () => {
  for (const id of createdProductIds) {
    await fetch(`${BACKEND}/api/products/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "x-admin-api-key": "test-admin-key" },
    }).catch(() => {});
  }
  createdProductIds.clear();
});

/** Sign in and wait for the admin key screen to disappear. */
async function loginAdmin(page, path = "/admin") {
  // This suite asserts on hardcoded English text throughout; pin the app to
  // English so it doesn't break now that vi is the i18n default. Dedicated
  // vi-default + language-switch coverage lives in public-routes.smoke.spec.js
  // and showroom-v2-viewer.spec.js instead of rewriting every assertion here.
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  await page.goto(path);
  await page.getByLabel("Username").fill("testadmin");
  await page.locator('input[name="password"]').fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-login-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

/** Navigate to /admin/products/:id/editor and wait for editor shell to settle. */
async function openEditor(page, productId) {
  await loginAdmin(page, `/admin/products/${encodeURIComponent(productId)}/editor`);
  // Skeleton must disappear and the topbar must be visible before we interact
  await page.locator(".pe-skeleton-shell").waitFor({ state: "hidden", timeout: 20_000 }).catch(() => {});
  await page.locator(".pe-topbar").waitFor({ state: "visible", timeout: 20_000 });
  await expect(page).toHaveTitle(/^Edit: .+ \| Showroom Admin$/);
}

const WORKSPACE_ITEM_BY_LEGACY_SECTION = {
  Appearance: "Appearance",
  Variants: "Variants",
  Media: "Media",
  Annotations: "Hotspots",
  Presentation: "Introduction",
};

const WORKSPACE_CONTEXT_BY_ITEM = {
  Model: "Product",
  Variants: "Product",
  Appearance: "3D space",
  "View mode": "3D space",
  Media: "Content",
  Hotspots: "Content",
  Introduction: "Content",
};

async function selectProductWorkspaceSection(page, _context, section) {
  const item = WORKSPACE_ITEM_BY_LEGACY_SECTION[section] ?? section;
  const context = WORKSPACE_CONTEXT_BY_ITEM[item];
  const navigation = page.getByRole("navigation", { name: "Product editor workspaces" });
  const contextTab = navigation.getByRole("tab", { name: context, exact: true });
  if (await contextTab.isVisible()) {
    if (await contextTab.getAttribute("aria-selected") !== "true") await contextTab.click();
    await navigation.getByRole("button", { name: item, exact: true }).click();
    return;
  }

  await navigation.locator(".pe-workspace-nav__compact-switcher--workspace .pe-workspace-nav__compact-switcher__trigger").click();
  await page.locator("#product-editor-workspace-context-menu")
    .getByRole("menuitem", { name: context, exact: true })
    .click();
  await navigation.locator(".pe-workspace-nav__compact-switcher--section .pe-workspace-nav__compact-switcher__trigger").click();
  await page.locator("#product-editor-workspace-section-menu")
    .getByRole("menuitem", { name: item, exact: true })
    .click();
}

async function openPublishInspector(page) {
  const releaseState = page.getByRole("button", { name: "Release state" });
  if (await releaseState.getAttribute("aria-expanded") !== "true") {
    await releaseState.click();
  }
}

async function enableRequiredIntro(productId) {
  const response = await fetch(`${BACKEND}/api/admin/products/${productId}/draft`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-admin-api-key": "test-admin-key" },
    body: JSON.stringify({ config: { introConfig: { enabled: true, autoPlay: true } } }),
  });
  expect(response.ok).toBe(true);
}

async function openProductInfo(page) {
  const editProductInfo = page.getByRole("button", { name: "Edit product information" });
  if (await editProductInfo.count()) {
    await editProductInfo.click();
  }
}

/** POST /api/admin/products (create draft) using the test-only admin API key. */
async function createDraftViaApi(name, extra = {}) {
  const res = await fetch(`${BACKEND}/api/admin/products`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-admin-api-key": "test-admin-key" },
    body: JSON.stringify({ name, ...extra }),
  });
  if (!res.ok) throw new Error(`Create draft failed: ${res.status}`);
  const body = await res.json();
  if (body?.id) createdProductIds.add(body.id);
  return body;
}

/** GET /api/admin/assets?kind=MODEL&status=READY — returns the first seeded READY model asset id. */
async function fetchReadyModelAssetId() {
  const res = await fetch(`${BACKEND}/api/admin/assets?kind=MODEL&status=READY`, {
    headers: { "x-admin-api-key": "test-admin-key" },
  });
  if (!res.ok) throw new Error(`Fetch ready model assets failed: ${res.status}`);
  const body = await res.json();
  const items = body.data ?? [];
  if (!items.length) throw new Error("No READY model assets found in the seeded database");
  return items[0].id;
}

test("workspace navigation keeps tasks reachable and separates View mode", async ({ page }) => {
  await openEditor(page, "chair");

  const workspaceNav = page.getByRole("navigation", { name: "Product editor workspaces" });
  await expect(workspaceNav.locator(".pe-workspace-nav__contexts")).toBeVisible();

  await expect(workspaceNav.locator(".pe-workspace-nav__compact-switcher--workspace")).toBeHidden();
  await expect(workspaceNav.locator(".pe-workspace-nav__compact-switcher--section")).toBeHidden();
  await selectProductWorkspaceSection(page, "Experience", "View mode");
  await expect(page.getByRole("group", { name: "Public view mode" })).toBeVisible();

  await selectProductWorkspaceSection(page, "Look", "Appearance");
  await expect(page.getByRole("heading", { name: "Quick setup" })).toBeVisible();
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 1: Editor shell loads and shows correct initial state
// ─────────────────────────────────────────────────────────────────────────────

test("editor shell loads for a published product", async ({ page }, testInfo) => {
  await openEditor(page, "chair");

  // Status badge should reflect PUBLISHED
  await expect(page.locator(".pe-topbar")).toBeVisible();

  // Autosave indicator should be present
  const autosave = page.locator(".pe-autosave");
  await expect(autosave).toBeVisible();

  await openPublishInspector(page);

  // Version panel shows "Last published" (chair is published)
  await expect(page.locator(".pe-panel--version")).toContainText("Last published");

  // Publish button exists (chair is published → shows "Republish")
  const publishBtn = page.locator(".pe-publish-btn");
  await expect(publishBtn).toBeVisible();

  // Checklist panel is present
  await expect(page.locator(".pe-checklist")).toBeVisible();

  // Topbar title and the action-button row must not overlap at the minimum
  // supported 1280px width, even for a published product (which adds an
  // extra "Open published viewer" button to the row).
  const topbarLayout = await page.evaluate(() => ({
    titleRight: document.querySelector(".pe-topbar-title").getBoundingClientRect().right,
    actionsLeft: document.querySelector(".pe-topbar-right").getBoundingClientRect().left,
  }));
  expect(topbarLayout.titleRight).toBeLessThanOrEqual(topbarLayout.actionsLeft);

  // Same check at the other E1-required viewport (1440x900), where the
  // workspace-status badges have room to reappear.
  await page.setViewportSize({ width: 1440, height: 900 });
  const topbarLayoutWide = await page.evaluate(() => ({
    titleRight: document.querySelector(".pe-topbar-title").getBoundingClientRect().right,
    actionsLeft: document.querySelector(".pe-topbar-right").getBoundingClientRect().left,
  }));
  expect(topbarLayoutWide.titleRight).toBeLessThanOrEqual(topbarLayoutWide.actionsLeft);

  // Capture a debug screenshot without mutating tracked snapshot fixtures.
  await page.screenshot({
    path: testInfo.outputPath("editor-shell.png"),
    fullPage: false,
  });
});

test("product editor groups status and secondary header actions like the showroom editor", async ({ page }) => {
  await openEditor(page, "chair");

  const topbar = page.locator(".pe-topbar");
  await expect(topbar.getByRole("button", { name: "Preview draft" })).toHaveCount(0);
  await expect(topbar.getByRole("button", { name: "Published viewer" })).toHaveCount(0);
  await expect(topbar.getByRole("button", { name: "Save" })).toHaveCount(0);

  await topbar.getByRole("button", { name: "Workspace status" }).click();
  const status = page.getByRole("dialog", { name: "Workspace status" });
  await expect(status).toContainText("Publish");
  await expect(status).toContainText("Model");

  await topbar.getByRole("button", { name: "More actions" }).click();
  const secondaryActions = topbar.getByRole("group", { name: "More actions" });
  await expect(secondaryActions.getByRole("button", { name: "Preview draft" })).toBeVisible();
  await expect(secondaryActions.getByRole("button", { name: "Published viewer" })).toBeVisible();
  await expect(secondaryActions.getByRole("button", { name: "Save" })).toBeVisible();

  await expect(topbar.locator(".pe-topbar-left").getByRole("button", { name: "Open command palette" })).toBeVisible();
  await expect(topbar.locator(".pe-topbar-left").getByRole("button", { name: "Keyboard shortcuts" })).toBeVisible();
});

test("catalog cover and gallery managers share the same two-pane modal layout", async ({ page }, testInfo) => {
  await openEditor(page, "chair");
  await selectProductWorkspaceSection(page, "Experience", "Media");

  await page.getByRole("button", { name: "Manage catalog cover" }).click();
  const coverDialog = page.getByRole("dialog", { name: "Choose catalog cover" });
  const coverSurface = coverDialog.locator(".pe-media-manager__surface");
  await expect(coverSurface).toHaveClass(/pe-cover-manager__surface/);
  await expect(coverDialog.locator(".pe-gallery-library-pane")).toBeVisible();
  await expect(coverDialog.getByText("Drop image or click to upload")).toBeVisible();
  const coverColumns = await coverSurface.evaluate((element) => getComputedStyle(element).gridTemplateColumns);
  expect(coverColumns.split(" ")).toHaveLength(2);

  await page.screenshot({ path: testInfo.outputPath("catalog-cover-manager.png"), fullPage: false });
  await coverDialog.getByRole("button", { name: "Close" }).click();

  await page.getByRole("button", { name: "Manage image gallery" }).click();
  const galleryDialog = page.getByRole("dialog", { name: "Gallery" });
  const gallerySurface = galleryDialog.locator(".pe-media-manager__surface");
  await expect(gallerySurface).toHaveClass(/pe-gallery-manager__surface/);
  await expect(galleryDialog.getByText("Images", { exact: true })).toBeVisible();
  await expect(galleryDialog.locator(".pe-gallery-library-pane")).toBeVisible();
  await expect(galleryDialog.getByText("Drop image or click to upload")).toBeVisible();
  const galleryColumns = await gallerySurface.evaluate((element) => getComputedStyle(element).gridTemplateColumns);
  expect(galleryColumns.split(" ")).toHaveLength(2);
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

  await openPublishInspector(page);

  // Checklist must list at least one error
  const errorItems = page.locator(".pe-checklist-item--error");
  await expect(errorItems).not.toHaveCount(0);

  // At least one error mentions missing model
  const errorTexts = await errorItems.allTextContents();
  const hasModelError = errorTexts.some((t) => /model/i.test(t));
  expect(hasModelError).toBe(true);
});

// Phase 5/G3: new products default to ordered hotspot navigation, not the
// retired guided-tour engine (see tasks/plan.md Phase 5). Verified through
// the real "create product" API + editor UI, not just a backend assertion,
// so a regression in either layer is caught.
test("a freshly created product defaults to hotspot navigation enabled", async ({ page }) => {
  const created = await createDraftViaApi("E2E New Product Nav Default");
  await openEditor(page, created.id);

  await selectProductWorkspaceSection(page, "Experience", "Annotations");
  await expect(page.getByLabel("Enable visitor navigation")).toBeChecked();
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 3: Revert to published restores settings
// ─────────────────────────────────────────────────────────────────────────────

test("revert to published restores a changed setting", async ({ page }) => {
  await openEditor(page, "chair");

  // Switch to Appearance workspace if not already there.
  await selectProductWorkspaceSection(page, "Look", "Appearance");
  await page.getByRole("button", { name: "Fine-tune lighting" }).click();

  // Find the floor color input and change it
  const floorColorInput = page.locator('input[type="color"]').first();
  const originalColor = await floorColorInput.evaluate((el) => el.value.toLowerCase()).catch(() => null);
  const changedColor = originalColor === "#ff0000" ? "#00ff00" : "#ff0000";

  // Change the color to something distinct
  await page.evaluate((nextColor) => {
    const input = document.querySelector('input[type="color"]');
    if (input) {
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      nativeInputValueSetter.call(input, nextColor);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, changedColor);

  // Wait for autosave to complete (indicator goes to "Saved")
  await page.locator(".pe-autosave").filter({ hasText: /saved/i }).waitFor({ timeout: 10_000 }).catch(() => {});

  // Click Revert to published and confirm in the accessible app dialog.
  await openPublishInspector(page);
  await page.locator(".pe-panel--version").getByRole("button", { name: /revert/i }).click();
  const revertResponsePromise = page.waitForResponse((response) => response.url().endsWith("/api/admin/products/chair/revert") && response.request().method() === "POST");
  await page.getByRole("dialog", { name: /revert the product draft/i }).getByRole("button", { name: /revert draft/i }).click();
  const revertResponse = await revertResponsePromise;
  expect(revertResponse.ok()).toBe(true);
  const revertedBody = await revertResponse.json();

  // After revert, the editor should reload without the custom color
  await page.locator(".pe-topbar").waitFor({ state: "visible", timeout: 20_000 });

  // The version panel should still show "Last published" (chair stays published)
  await expect(page.locator(".pe-panel--version")).toContainText("Last published");
  await expect(page.locator(".pe-panel--version").getByRole("button", { name: /revert/i })).toBeEnabled();

  // The floor color input should return to the published value.
  if (originalColor) {
    expect((revertedBody.configSnapshot?.floorConfig?.color ?? "#0f1117").toLowerCase()).toBe(originalColor);
    await expect(floorColorInput).toHaveValue(originalColor);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 3b: A fresh draft with name, slug, and a READY model publishes successfully
// ─────────────────────────────────────────────────────────────────────────────

test("fixing the blocking issues and clicking Publish succeeds", async ({ page }) => {
  const modelAssetId = await fetchReadyModelAssetId();
  const created = await createDraftViaApi("E2E Successful Publish Test", { modelAssetId });
  try {
    await enableRequiredIntro(created.id);
    await openEditor(page, created.id);

    // Model is already attached at creation, but slug is still missing — set it
    // via the "from name" generator in the Product Info form (RightPanel).
    await openProductInfo(page);
    await page.getByRole("button", { name: /from name/i }).click();

    const publishBtn = page.locator(".pe-publish-btn");
    await expect(publishBtn).toBeEnabled({ timeout: 10_000 });

    await publishBtn.click();

    // Publish button shows its transient success state, then the version panel
    // reflects the new published timestamp.
    await expect(publishBtn).toContainText(/published/i, { timeout: 10_000 });
    await openPublishInspector(page);
    await expect(page.locator(".pe-panel--version")).toContainText("Last published", { timeout: 10_000 });
  } finally {
    // This test publishes a real product; other e2e specs (e.g. public-routes.smoke.spec.js)
    // assert an exact published-product count against the shared e2e database, so it must
    // not be left behind.
    await fetch(`${BACKEND}/api/admin/products/${created.id}`, {
      method: "DELETE",
      headers: { "x-admin-api-key": "test-admin-key" },
    });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Test 4: Keyboard shortcut H switches to hotspot mode
// ─────────────────────────────────────────────────────────────────────────────

test("Daylight saves, publishes, and reloads as an Orbit-only product presentation", async ({ page }) => {
  const modelAssetId = await fetchReadyModelAssetId();
  const created = await createDraftViaApi("E2E Daylight Product", { modelAssetId });
  try {
    await enableRequiredIntro(created.id);

    await openEditor(page, created.id);
    await selectProductWorkspaceSection(page, "Product", "Model");
    await openProductInfo(page);
    await page.getByRole("button", { name: /from name/i }).click();
    await selectProductWorkspaceSection(page, "Look", "Appearance");

    const daylightPresentation = page.getByRole("group", { name: "Presentation" });
    const daylightSave = page.waitForResponse((response) => (
      response.url().endsWith(`/api/admin/products/${created.id}/draft`)
      && response.request().method() === "PATCH"
    ));
    await daylightPresentation.getByRole("button", { name: "Daylight" }).click();
    expect((await daylightSave).ok()).toBe(true);

    await expect(daylightPresentation.getByRole("button", { name: "Daylight" })).toHaveAttribute("aria-pressed", "true");
    await selectProductWorkspaceSection(page, "Look", "View mode");
    const publicViewMode = page.getByRole("group", { name: "Public view mode" });
    await expect(publicViewMode.getByRole("button", { name: "Showcase" })).toBeDisabled();
    await expect(page.getByText("Choose Studio lighting before switching to Showcase view.")).toBeVisible();

    const publishButton = page.locator(".pe-publish-btn");
    await expect(publishButton).toBeEnabled({ timeout: 10_000 });
    await publishButton.click();
    await expect(publishButton).toContainText(/published/i, { timeout: 10_000 });

    await page.reload();
    await page.locator(".pe-topbar").waitFor({ state: "visible", timeout: 20_000 });
    await selectProductWorkspaceSection(page, "Look", "Appearance");
    await expect(page.getByRole("group", { name: "Presentation" }).getByRole("button", { name: "Daylight" })).toHaveAttribute("aria-pressed", "true");
    await selectProductWorkspaceSection(page, "Look", "View mode");
    await expect(page.getByRole("group", { name: "Public view mode" }).getByRole("button", { name: "Orbit" })).toHaveAttribute("aria-pressed", "true");

    await page.goto(`/products/${created.id}/view`);
    await expect(page.locator(".public-product-viewer")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("group", { name: "Lighting" }).getByRole("button", { name: "Daylight" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("group", { name: "View mode" }).getByRole("button", { name: "Showcase" })).toBeDisabled();
  } finally {
    await fetch(`${BACKEND}/api/admin/products/${created.id}`, {
      method: "DELETE",
      headers: { "x-admin-api-key": "test-admin-key" },
    });
  }
});

test("keyboard shortcut H switches to hotspot mode", async ({ page }) => {
  await openEditor(page, "chair");

  // Focus the page body (not an input) and press H
  await page.locator(".pe-topbar").click();
  await page.keyboard.press("h");

  await expect(page.getByRole("region", { name: "Hotspots" })).toBeVisible();
});

test("dirty editor stays open when immediate autosave fails before navigation", async ({
  page,
  expectCoreApiFailure,
  expectConsoleError,
}) => {
  await openEditor(page, "chair");

  expectCoreApiFailure({
    method: "PATCH",
    pathname: "/api/admin/products/chair/draft",
    status: 500,
  });
  expectConsoleError("Failed to load resource: the server responded with a status of 500 (Internal Server Error)");
  await page.route("**/api/admin/products/chair/draft", async (route) => {
    if (route.request().method() === "PATCH") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "save failed" }) });
      return;
    }
    await route.continue();
  });

  await page.getByLabel("Product name").fill(`Chair dirty ${Date.now()}`);
  await page.getByRole("button", { name: /back/i }).click();

  await expect(page).toHaveURL(/\/admin\/products\/chair\/editor/);
  await expect(page.getByRole("alert")).toContainText(/Autosave failed/i);
});

test("settings preset browser opens and shows empty state when no presets are configured", async ({ page }) => {
  await openEditor(page, "chair");

  await selectProductWorkspaceSection(page, "Look", "Appearance");
  await page.getByRole("button", { name: "Fine-tune lighting" }).click();
  await page.getByRole("button", { name: /Browse floor presets/i }).click();

  await expect(page.getByRole("dialog", { name: "Browse presets" })).toBeVisible();
  await expect(page.getByText(/No presets available/i)).toBeVisible();
});

test("editor header opens the draft preview workspace and canvas toolbar exposes contextual tools", async ({ page }) => {
  await openEditor(page, "chair");

  const workspaceNav = page.getByRole("navigation", { name: "Product editor workspaces" });
  await expect(workspaceNav.locator(".pe-workspace-nav__contexts")).toBeVisible();
  await expect(workspaceNav.locator(".pe-workspace-nav__compact-switcher--workspace")).toBeHidden();
  await expect(workspaceNav.locator(".pe-workspace-nav__compact-switcher--section")).toBeHidden();

  const toolbar = page.locator(".pe-canvas-toolbar");
  await expect(toolbar.getByRole("button", { name: "Reset view" })).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Open preview" })).toHaveCount(0);
  await expect(toolbar.getByRole("button", { name: "Fullscreen" })).toHaveCount(0);

  await selectProductWorkspaceSection(page, "Experience", "Annotations");
  await page.locator(".pe-topbar").getByRole("button", { name: "More actions" }).click();
  await page.locator(".pe-topbar").getByRole("button", { name: /Preview draft/i }).click();
  await expect(page.getByText("Current draft")).toBeVisible();
  await expect(page.locator(".pe-topbar").getByRole("button", { name: /Exit preview/i })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Product editor workspaces" })).toHaveCount(0);
  await page.locator(".pe-topbar").getByRole("button", { name: /Exit preview/i }).click();
  await expect(page.getByRole("region", { name: "Hotspots" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add hotspot" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Floor" })).toBeVisible();
  const navigationToggle = page.getByLabel("Enable visitor navigation");
  const navigationWasEnabled = await navigationToggle.isChecked();
  if (!navigationWasEnabled) await navigationToggle.check();
  await expect(navigationToggle).toBeChecked();
  await expect(page.getByRole("button", { name: "Preview annotation navigation" })).toBeDisabled();
  if (!navigationWasEnabled) {
    await navigationToggle.uncheck();
    await expect(navigationToggle).not.toBeChecked();
  }

  await expect(workspaceNav.getByRole("button", { name: "Tour" })).toHaveCount(0);
  await expect(toolbar.getByRole("button", { name: "Capture tour step from current view" })).toHaveCount(0);

  await selectProductWorkspaceSection(page, "Experience", "Presentation");
  await expect(toolbar.getByRole("button", { name: "Play intro preview" })).toBeVisible();

  await selectProductWorkspaceSection(page, "Appearance", "Variants");
  await expect(toolbar.getByRole("button", { name: "Reset variant preview" })).toBeVisible();
});

test("leaving Annotations clears an armed hotspot tool before returning", async ({ page }) => {
  await openEditor(page, "chair");

  await selectProductWorkspaceSection(page, "Experience", "Annotations");
  await page.getByRole("button", { name: "Add hotspot" }).click();
  await expect(page.locator(".pe-active-tool-context")).toBeVisible();

  await selectProductWorkspaceSection(page, "Product", "Model");
  await selectProductWorkspaceSection(page, "Experience", "Annotations");

  await expect(page.getByRole("button", { name: "Add hotspot" })).not.toHaveClass(/is-active/);
  await expect(page.getByRole("button", { name: "Cancel hotspot placement" })).toHaveCount(0);
});

test("editor exposes persistent inspector, resizable panels, focus canvas, and command palette", async ({ page }) => {
  await openEditor(page, "chair");

  const inspector = page.getByRole("region", { name: "Inspector" });
  await expect(inspector).toBeVisible();
  await expect(page.getByRole("button", { name: "Release state" })).toBeVisible();
  await openPublishInspector(page);
  await expect(inspector.getByText("Publish Checklist")).toBeVisible();
  await expect(page.getByRole("separator", { name: "Resize workspace panel" })).toBeVisible();
  await expect(page.getByRole("separator", { name: "Resize inspector panel" })).toBeVisible();
  const leftSeparator = page.getByRole("separator", { name: "Resize workspace panel" });
  const widthBefore = Number(await leftSeparator.getAttribute("aria-valuenow"));
  await leftSeparator.press("ArrowRight");
  expect(Number(await leftSeparator.getAttribute("aria-valuenow"))).toBeGreaterThan(widthBefore);

  await page.getByRole("button", { name: "Focus canvas" }).click();
  await expect(page.locator(".pe-sidebar-left")).toHaveCount(0);
  await expect(page.locator(".pe-sidebar-right")).toHaveCount(0);
  await page.getByRole("button", { name: "Exit focus canvas" }).click();

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Editor commands" });
  await expect(palette).toBeVisible();
  await palette.getByRole("searchbox").fill("media");
  await palette.getByRole("option", { name: "Open Media" }).click();
  await expect(page.getByRole("region", { name: "Media" })).toBeVisible();

  await page.setViewportSize({ width: 1024, height: 720 });
  await expect(page.locator(".pe-center")).toBeVisible();
  expect(await page.locator(".pe-shell").evaluate((shell) => shell.scrollWidth <= shell.clientWidth)).toBe(true);
});

// ─────────────────────────────────────────────────────────────────────────────
// T7 fault matrix: a never-settling (hung, not rejected) model/HDR request
// must still reach a bounded terminal state on its own, without a page
// reload — this is the core regression tasks/product-scene-lifecycle-
// architecture-plan.md exists to fix. The reducer/controller already prove
// the timeout logic with fake timers; this proves the real wall-clock
// timeout actually fires in a real browser tab.
// ─────────────────────────────────────────────────────────────────────────────

test("command palette uses detailed rows and stays above editor overlays", async ({ page }) => {
  await openEditor(page, "chair");

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Editor commands" });

  await expect(palette).toBeVisible();
  await expect(palette.getByRole("group", { name: "Workspaces" })).toBeVisible();
  await expect(palette.getByRole("group", { name: "Actions" })).toBeVisible();
  await expect(palette.locator(".pe-command-result__description").first()).toBeVisible();
  expect(await palette.locator(".pe-command-result__description").first().evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize))).toBeLessThan(12);
  await expect(palette.locator(".pe-command-result__shortcut").first()).toBeVisible();
  expect(await page.locator(".pe-command-backdrop").evaluate((element) => Number(getComputedStyle(element).zIndex))).toBeGreaterThan(1200);

  await palette.getByRole("searchbox").fill("media library");
  await expect(palette.getByRole("option", { name: /Open Media/ })).toBeVisible();
});

test("a never-settling model reaches failed within its budget and offers in-place retry, no reload", async ({
  page,
  expectConsoleError,
  expectPageError,
}) => {
  expectConsoleError("Failed to load resource: the server responded with a status of 404 (Not Found)");
  expectPageError(
    `Could not load ${BACKEND}/storage/models/product.glb?__retry=1: fetch for "${BACKEND}/storage/models/product.glb?__retry=1" responded with 404: Not Found`,
  );
  let modelRequests = 0;
  await page.route("**/storage/models/**", async (route) => {
    modelRequests += 1;
    // Request 1 hangs forever (never fulfilled, never continued) to prove the
    // bounded-timeout path. Every request after that returns a clean 404 —
    // deliberately NOT "let the real file through" — because the browser can
    // coalesce a second identical in-flight request with the still-pending
    // first one, making "did the retry get a genuinely new attempt" ambiguous.
    // A distinct rejection proves the retry both (a) issued a real new
    // network attempt (request count increments) and (b) reached its own,
    // independent terminal state, without depending on that coalescing detail.
    if (modelRequests === 1) return;
    return route.fulfill({ status: 404, body: "missing model" });
  });

  await openEditor(page, "chair");

  // Bounded terminal state (A3): the loading overlay must not persist forever.
  await expect(page.locator(".pe-canvas-asset-loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".pe-canvas-no-model")).toBeVisible();
  const retryButton = page.getByRole("button", { name: "Retry" });
  await expect(retryButton).toBeVisible();

  // Retry reaches its own terminal state in place — no reload, no navigation
  // — and it is a genuinely new attempt, not the first one finally settling.
  await retryButton.click();
  await expect.poll(() => modelRequests, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.locator(".pe-canvas-no-model")).toBeVisible();
  await expect(retryButton).toBeVisible();

  // The first request is intentionally left unresolved to exercise the app's
  // timeout budget. Close the page explicitly so Playwright does not wait on
  // that synthetic route forever during fixture teardown.
  await page.close();
});

test("a never-settling HDR degrades within its budget while the model stays interactive", async ({ page }) => {
  await page.route("**/*.hdr", async () => {}); // hang forever
  await page.route("**/*.hdr?**", async () => {});

  await openEditor(page, "chair");

  await expect(page.locator(".pe-canvas-asset-loading")).toHaveCount(0, { timeout: 15_000 });
  // Model itself is unaffected — no error block, no reload needed.
  await expect(page.locator(".pe-canvas-no-model")).toHaveCount(0);
  await expect(page.locator("canvas")).toBeVisible();
});
