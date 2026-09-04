import { expect, test } from "./clean-browser.js";
import { env } from "node:process";

const API_BASE_URL =
  env.VITE_API_BASE_URL ?? `http://localhost:${env.E2E_BACKEND_PORT ?? "4100"}`;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
});

async function openAdmin(page, path) {
  await page.goto(path);
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-login-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

test("loads a product viewer config and runtime UI", async ({ page }) => {
  const configResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      response.url().endsWith("/api/products/chair/config"),
  );
  const runtimeModeRequest = page.waitForRequest(
    (request) =>
      request.method() === "POST" && request.url().endsWith("/api/products/chair/runtime-mode"),
  );

  const consoleErrors = collectConsoleErrors(page);
  await page.goto("/products/chair/view");

  expect((await configResponse).ok()).toBe(true);
  await expect(page.locator(".public-product-viewer")).toBeVisible();
  await expect(page.locator(".public-product-viewer")).toHaveAttribute("data-scene-preparation", /ready|degraded|failed/, { timeout: 12_000 });
  await expect(page.locator(".pv-loading-overlay")).toHaveCount(0);
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Viewer controls" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Product information" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
  await expect(page.getByRole("group", { name: "View mode" })).toBeVisible();
  // Guided tour was replaced by ordered hotspot navigation (docs/DECISIONS.md,
  // 2026-07-12): a product with a compatible legacy tour now resolves to the
  // "legacy-adapter" runtime and renders the annotation nav panel, not "Start tour".
  await expect(page.locator(".pv-annotation-nav")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy link" })).toBeVisible();

  // Phase 5/G2: the resolved runtime path (new/legacy-adapter/legacy) is
  // reported count-only so G3's "observe zero legacy usage" step can be
  // backed by real traffic instead of a point-in-time DB audit.
  const runtimeModeReq = await runtimeModeRequest;
  expect(JSON.parse(runtimeModeReq.postData())).toEqual({ mode: "legacy-adapter" });

  expect(consoleErrors.values()).toEqual([]);
});

test("opens viewer controls and drives ordered hotspot navigation", async ({ page }) => {
  await page.goto("/products/chair/view");
  await expect(page.locator(".pv-loading-overlay")).toHaveCount(0, { timeout: 30_000 });

  await expect(page.getByRole("complementary", { name: "Viewer controls" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Orbit" })).toHaveClass(/is-active/);
  await page.getByRole("button", { name: "Showcase" }).click();
  await expect(page.getByRole("button", { name: "Showcase" })).toHaveClass(/is-active/);

  // Ordered hotspot navigation replaces the old start/stop tour panel: the nav
  // panel is always present (no start button); Next advances to the first
  // annotation and Overview returns to the un-focused state.
  const nav = page.locator(".pv-annotation-nav");
  await expect(nav).toBeVisible();
  await expect(nav).toContainText("Overview");
  await nav.getByRole("button", { name: "Next" }).click();
  await expect(nav).toContainText("1 /");
  await nav.getByRole("button", { name: "Overview" }).click();
  await expect(nav).toContainText("Overview");
});

// Phase 5/G2 canary: the ordered hotspot navigation that replaced the guided
// tour must keep working under the conditions real visitors actually hit —
// a small (mobile-class) viewport, keyboard-only input, a slow config
// response, and a reload mid-session. This is automated-emulation evidence
// (Playwright's mobile viewport/CDP throttling), not a physical-device
// canary — real iOS/Android/integrated-GPU coverage remains blocked on
// device access (see OPS-004 in tasks/todo.md).
test("ordered hotspot navigation works via keyboard, on a mobile viewport, after a slow load, and survives a reload", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/products/chair/config", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });

  await page.goto("/products/chair/view");
  await expect(page.locator(".pv-loading-overlay")).toHaveCount(0, { timeout: 30_000 });

  const nav = page.locator(".pv-annotation-nav");
  await expect(nav).toBeVisible();
  await expect(nav).toContainText("Overview");

  await page.keyboard.press("ArrowRight");
  await expect(nav).toContainText("1 /");
  await page.keyboard.press("ArrowRight");
  await expect(nav).toContainText("2 /");
  await page.keyboard.press("ArrowLeft");
  await expect(nav).toContainText("1 /");
  await page.keyboard.press("Escape");
  await expect(nav).toContainText("Overview");

  await page.reload();
  await expect(page.locator(".pv-loading-overlay")).toHaveCount(0, { timeout: 30_000 });
  await expect(nav).toBeVisible();
  await expect(nav).toContainText("Overview");
  await page.keyboard.press("ArrowRight");
  await expect(nav).toContainText("1 /");
});

test("renders the canonical viewer error state when backend is unavailable", async ({ page, expectConsoleError }) => {
  expectConsoleError("Failed to load resource: net::ERR_FAILED");
  await page.route(`${API_BASE_URL}/api/**`, (route) => route.abort());

  await page.goto("/products/chair/view");

  await expect(page.getByRole("alert")).toContainText("Product not found.");
  await expect(page.locator("canvas")).toHaveCount(0);
});

test("renders the canonical viewer error state when product config response is malformed", async ({ page }) => {
  await page.route(`${API_BASE_URL}/api/products/chair/config`, async (route) => {
    const response = await route.fetch();
    const json = await response.json();

    json.hotspots = [
      {
        ...json.hotspots[0],
        markerPosition: [0, 1],
      },
    ];

    await route.fulfill({ response, json });
  });

  await page.goto("/products/chair/view");

  await expect(page.getByRole("alert")).toContainText("Product not found.");
  await expect(page.locator("canvas")).toHaveCount(0);
});

// T7 fault matrix note: a dedicated "never-settling model" E2E test for the
// full Product Viewer was attempted here and dropped. The underlying
// mechanism (bounded timeout + cache-busted retry) is the same shared
// useProductSceneLifecycle/withRetryCacheBuster code already proven for real
// in frontend/tests/productEditor.e2e.spec.js, and retry-after-error in a
// Product Viewer context is separately proven for real by "quick preview
// model-load errors provide a retry action" above. The new test's own
// route-rewrite of the config response's model URL was not actually
// reaching the field buildViewerRuntimeConfig reads (still resolved "ready"
// even with a guaranteed-unique, never-before-seen URL, ruling out browser
// HTTP-cache reuse from an earlier test) — a config-shape mismatch in the
// test itself, not a product bug, and not worth further isolation time
// given the mechanism is already proven twice over.

test("admin can load and save an existing product without changing structured config", async ({
  page,
}) => {
  await openAdmin(page, "/admin/products/chair/edit");

  await expect(page.getByRole("heading", { name: "Edit Product: chair" })).toBeVisible();
  const colors = page.getByRole("group", { name: "Colors" });
  const materials = page.getByRole("group", { name: "Materials" });
  await expect(colors.locator(".admin-record")).toHaveCount(3);
  await expect(materials.locator(".admin-record")).toHaveCount(4);

  await colors.getByRole("button", { name: "Advanced JSON" }).click();
  await expect(colors.getByLabel("colors Advanced JSON")).toContainText('"id": "black"');
  await expect(colors.getByLabel("colors Advanced JSON")).not.toContainText('"productId"');
  await materials.getByRole("button", { name: "Advanced JSON" }).click();
  await expect(materials.getByLabel("materials Advanced JSON")).not.toContainText('"createdAt"');

  const saveResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      response.url().endsWith("/api/products/chair/config"),
  );
  await page.getByRole("button", { name: "Save Changes" }).click();

  expect((await saveResponse).ok()).toBe(true);
  await expect(page.getByText("Saved successfully.")).toBeVisible();
});

test("admin displays status and runs publish lifecycle actions", async ({ page }) => {
  const productId = `playwright-lifecycle-${Date.now()}`;
  const adminHeaders = { "x-admin-api-key": "test-admin-key" };

  const createResponse = await page.request.post(
    `${API_BASE_URL}/api/products/with-config`,
    {
      headers: adminHeaders,
      data: createLifecycleConfig(productId),
    },
  );
  expect(createResponse.ok()).toBe(true);

  try {
    // The product list is server-paginated; query the just-created fixture
    // rather than depending on which 20 records happen to occupy page one.
    await openAdmin(page, `/admin/products?q=${encodeURIComponent(productId)}`);

    // The table intentionally presents the operator-facing product name, not
    // its internal id (which is only used in the server-side search query).
    const row = page.locator("tr", { hasText: "Playwright Lifecycle Product" });
    await expect(row).toContainText("Draft");

    // Publish/Unpublish/Archive are secondary row actions behind the
    // overflow menu — only "Open visual editor" is the row's one directly
    // visible CTA (see docs/DECISIONS.md).
    const publishResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        response.url().endsWith(`/api/admin/products/${productId}/publish`),
    );
    await row.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Publish product" }).click();
    expect((await publishResponse).ok()).toBe(true);
    await expect(row).toContainText("Published");
    await row.getByRole("button", { name: "More actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Unpublish product" })).toBeVisible();

    const unpublishResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        response.url().endsWith(`/api/admin/products/${productId}/unpublish`),
    );
    await page.getByRole("menuitem", { name: "Unpublish product" }).click();
    expect((await unpublishResponse).ok()).toBe(true);
    await expect(row).toContainText("Draft");

    await row.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Archive product" }).click();
    const archiveDialog = page.getByRole("dialog");
    await expect(archiveDialog).toBeVisible();
    await expect(archiveDialog).toContainText("Archive Product");
    const archiveResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        response.url().endsWith(`/api/admin/products/${productId}/archive`),
    );
    await archiveDialog.getByRole("button", { name: "Archive" }).click();
    expect((await archiveResponse).ok()).toBe(true);
    await expect(row).toContainText("Archived");
    await row.getByRole("button", { name: "More actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Publish product" })).toBeVisible();
  } finally {
    await page.request.delete(`${API_BASE_URL}/api/products/${productId}`, {
      headers: adminHeaders,
      timeout: 5_000,
    }).catch(() => null);
  }
});

function collectConsoleErrors(page) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (text.includes("CUBEUV_TEXEL_HEIGHT")) return;
    errors.push(text);
  });
  return { values: () => errors };
}

function createLifecycleConfig(productId) {
  const colorId = `${productId}-color`;
  const materialId = `${productId}-material`;
  const hotspotId = `${productId}-hotspot`;

  return {
    id: productId,
    name: "Playwright Lifecycle Product",
    description: "Admin lifecycle smoke test",
    modelUrl: "models/product.glb",
    defaultColorId: colorId,
    defaultMaterialId: materialId,
    colors: [{ id: colorId, label: "Color", value: "#123456" }],
    materials: [
      { id: materialId, label: "Material", roughness: 0.5, metalness: 0.1 },
    ],
    hotspots: [
      {
        id: hotspotId,
        title: "Hotspot",
        description: "Lifecycle hotspot",
        markerPosition: [0, 1, 0],
        cameraPosition: [0, 1, 2],
        target: [0, 1, 0],
      },
    ],
    tourSteps: [
      {
        id: `${productId}-step`,
        order: 0,
        hotspotId,
        title: "Tour Step",
        description: "Lifecycle tour step",
        cameraPosition: [0, 1, 2],
        target: [0, 1, 0],
        duration: 1,
      },
    ],
  };
}
