import { expect, test } from "@playwright/test";
import { env } from "node:process";

const API_BASE_URL =
  env.VITE_API_BASE_URL ?? `http://localhost:${env.E2E_BACKEND_PORT ?? "4100"}`;

// This suite asserts on hardcoded English text throughout; pin the app to
// English so it doesn't break now that vi is the i18n default. Dedicated
// vi-default + language-switch coverage lives in public-routes.smoke.spec.js
// and showroom-v2-viewer.spec.js instead of rewriting every assertion here.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
});

test("loads products, selected config, environments and runtime UI", async ({
  page,
}) => {
  const productsResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      response.url().endsWith("/api/products"),
  );
  const productConfigResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      response.url().endsWith("/api/products/chair/config"),
  );
  const environmentsResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      response.url().endsWith("/api/environments"),
  );

  const consoleErrors = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // Skip only the specific Three.js env-map shader compile failure that appears under
    // SwiftShader (headless CI renderer). SwiftShader rejects the CUBEUV_TEXEL_HEIGHT
    // assignment (const int → highp float) in the built-in equirectangular env-map shader.
    // This is not reproducible with real GPU drivers and is unrelated to our code.
    // Using the exact shader symbol as the allowlist key keeps this narrow — any other
    // WebGL/GLSL error, including errors in our own materials, will still reach consoleErrors.
    if (text.includes("CUBEUV_TEXEL_HEIGHT")) return;
    consoleErrors.push(text);
  });

  await page.goto(
    "/showroom/chair?color=black&material=matte&environment=studio",
  );

  expect((await productsResponse).ok()).toBe(true);
  expect((await productConfigResponse).ok()).toBe(true);
  expect((await environmentsResponse).ok()).toBe(true);
  await expect(page.locator(".config-loading")).toHaveCount(0);
  await expect(page.locator(".showroom-loading-overlay")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.locator("main.showroom-app")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Showroom actions" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Customize product" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start guided tour" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Capture and share" })).toBeVisible();
  await expect(page.getByLabel("Product", { exact: true })).toHaveValue(
    "chair",
    { timeout: 30_000 },
  );
  expect(
    await page.getByLabel("Product", { exact: true }).locator("option").count(),
  ).toBeGreaterThan(0);

  await expect(page).toHaveURL(/\/showroom\/chair/);
  await expect(page).toHaveURL(/color=black/);
  await expect(page).toHaveURL(/material=matte/);
  await expect(page).toHaveURL(/environment=studio/);

  // Proves the HDR fixture loaded (no "Bad File Format" from HDRLoader/RGBELoader).
  // The CUBEUV_TEXEL_HEIGHT SwiftShader GLSL error is the only filtered error class above.
  expect(consoleErrors).toEqual([]);
});

test("switches product and restores it from the saved URL", async ({ page, context }) => {
  test.setTimeout(90_000);

  await page.goto("/showroom/chair?environment=studio");
  await expect(page.locator(".showroom-loading-overlay")).toHaveCount(0, {
    timeout: 30_000,
  });
  await expect(page.getByLabel("Product", { exact: true })).toHaveValue(
    "chair",
    { timeout: 30_000 },
  );

  const tableConfigResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/products/table/config"),
  );
  await page.getByLabel("Product", { exact: true }).selectOption("table");

  expect((await tableConfigResponse).ok()).toBe(true);
  await expect(page.getByLabel("Product", { exact: true })).toHaveValue(
    "table",
  );
  await expect(page).toHaveURL(/\/showroom\/table/);
  await expect(page).toHaveURL(/color=table-natural/);
  await expect(page).toHaveURL(/material=table-oak/);
  await expect(page).toHaveURL(/environment=studio/);

  const savedUrl = page.url();
  await page.close();
  const reloadedPage = await context.newPage();
  await reloadedPage.goto(savedUrl);
  await expect(reloadedPage.getByLabel("Product", { exact: true })).toHaveValue(
    "table",
    { timeout: 30_000 },
  );
  await expect(reloadedPage).toHaveURL(/\/showroom\/table/);
});

test("repeated product switching does not crash the showroom", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("/showroom/chair");
  const selector = page.getByLabel("Product", { exact: true });

  for (const productId of ["table", "chair", "table", "chair", "table", "chair"]) {
    const configResponse = page.waitForResponse((response) =>
      response.url().endsWith(`/api/products/${productId}/config`),
    );

    await selector.selectOption(productId);
    expect((await configResponse).ok()).toBe(true);
    await expect(selector).toHaveValue(productId);
    await expect(page.locator("canvas")).toBeVisible();
    await expect(page.locator(".config-loading")).toHaveCount(0);
  }

  await expect(page.locator("main.showroom-app")).toBeVisible();
  await page.getByRole("button", { name: "Customize product" }).click();
  await expect(page.locator(".product-configurator")).toBeVisible();
});

test("opens showroom controls on demand and preserves guided tour behavior", async ({
  page,
}) => {
  await page.goto("/showroom/chair");
  await expect(page.locator(".showroom-loading-overlay")).toHaveCount(0, {
    timeout: 30_000,
  });

  await expect(page.locator(".product-configurator")).toHaveCount(0);
  await page.getByRole("button", { name: "Customize product" }).click();
  await expect(page.getByRole("complementary", { name: "Customize product" })).toBeVisible();
  await expect(page.locator(".product-configurator")).toBeVisible();

  await page.getByRole("button", { name: "Environment" }).click();
  await expect(page.getByRole("complementary", { name: "Environment" })).toBeVisible();
  await expect(page.getByLabel("Showroom environment")).toBeVisible();

  await page.getByRole("button", { name: "Showroom controls" }).click();
  await expect(page.getByRole("complementary", { name: "Showroom controls" })).toBeVisible();
  await expect(page.getByLabel("Navigation mode")).toBeVisible();
  await expect(page.getByText(/FPS$/)).toBeVisible();

  await page.getByRole("button", { name: "Start guided tour" }).click();
  await expect(page.locator(".guided-tour-controls")).toBeVisible();
  const exitTour = page.getByRole("button", { name: "Exit Tour" });
  await expect(exitTour).toBeVisible();
  await exitTour.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".guided-tour-controls")).toHaveCount(0);
});

test("falls back safely when URL product is invalid", async ({ page }) => {
  const productsResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/products"),
  );

  await page.goto("/showroom/invalid");
  const products = await (await productsResponse).json();
  const fallbackProduct = products[0];

  await expect(page.getByLabel("Product", { exact: true })).toHaveValue(
    fallbackProduct.id,
  );
  await expect(page).toHaveURL(new RegExp(`/showroom/${fallbackProduct.id}`));
  await expect(page.locator("canvas")).toBeVisible();
});

test("renders fallback and error state when backend is unavailable", async ({
  page,
}) => {
  await page.route(`${API_BASE_URL}/api/**`, (route) => route.abort());

  await page.goto("/showroom/chair");

  await expect(page.getByRole("alert")).toContainText(
    "Product service is unavailable",
  );
  // canvas is not visible when the product service is completely unavailable
  await expect(page.locator(".config-loading")).toBeVisible();
});

test("falls back safely when product config response is malformed", async ({
  page,
}) => {
  await page.route(`${API_BASE_URL}/api/products/chair/config`, async (route) => {
    const response = await route.fetch();
    const json = await response.json();

    json.hotspots = [
      {
        ...json.hotspots[0],
        markerPosition: [0, 1],
      },
    ];

    await route.fulfill({
      response,
      json,
    });
  });

  await page.goto("/showroom/chair");

  await expect(page.getByRole("alert")).toContainText(
    "This product configuration is unavailable",
  );
  await expect(page.locator(".config-loading")).toBeVisible();
});

test("falls back safely when environment response contains an invalid vector", async ({
  page,
}) => {
  await page.route(`${API_BASE_URL}/api/environments`, async (route) => {
    const response = await route.fetch();
    const json = await response.json();

    json[0] = {
      ...json[0],
      directionalPosition: [1, 2],
    };

    await route.fulfill({
      response,
      json,
    });
  });

  await page.goto("/showroom/chair");

  await expect(page.locator(".config-loading")).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText(
    "Environment API unavailable. Neutral lighting is active.",
  );
  await expect(page.locator("canvas")).toBeVisible();
});

test("admin can load and save an existing product without changing structured config", async ({
  page,
}) => {
  const loginRes = await page.request.post(`${API_BASE_URL}/api/admin/auth`, {
    data: { username: "testadmin", password: "testpassword" },
  });
  const { token } = await loginRes.json();
  await page.addInitScript((t) => {
    window.localStorage.setItem("showroom_admin_token", t);
  }, token);

  await page.goto("/admin/products/chair/edit");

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

  const loginRes = await page.request.post(`${API_BASE_URL}/api/admin/auth`, {
    data: { username: "testadmin", password: "testpassword" },
  });
  const { token } = await loginRes.json();

  try {
    await page.addInitScript((t) => {
      window.localStorage.setItem("showroom_admin_token", t);
    }, token);
    await page.goto("/admin/products");

    const row = page.locator("tr", { hasText: productId });
    await expect(row).toContainText("Draft");

    await row.getByRole("button", { name: "Publish" }).click();
    await expect(row).toContainText("Published");
    await expect(row.getByRole("button", { name: "Unpublish" })).toBeVisible();

    await row.getByRole("button", { name: "Unpublish" }).click();
    await expect(row).toContainText("Draft");

    await row.getByRole("button", { name: "Archive" }).click();
    await expect(row).toContainText("Archived");
    await expect(row.getByRole("button", { name: "Publish" })).toBeVisible();
  } finally {
    await page.request.delete(`${API_BASE_URL}/api/products/${productId}`, {
      headers: adminHeaders,
    });
  }
});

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
