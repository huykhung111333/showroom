import { expect, test } from "@playwright/test";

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

  await page.goto(
    "/?product=chair&color=black&material=matte&environment=dusk",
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
  await expect(page.getByLabel("Product", { exact: true })).toHaveValue(
    "chair",
  );
  expect(
    await page.getByLabel("Product", { exact: true }).locator("option").count(),
  ).toBeGreaterThan(0);

  await expect(page).toHaveURL(/product=chair/);
  await expect(page).toHaveURL(/color=black/);
  await expect(page).toHaveURL(/material=matte/);
  await expect(page).toHaveURL(/environment=dusk/);
});

test("switches product and restores it from URL reload", async ({ page }) => {
  await page.goto("/?product=chair&environment=dusk");
  await expect(page.getByLabel("Product", { exact: true })).toHaveValue(
    "chair",
  );

  const tableConfigResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/products/table/config"),
  );
  await page.getByLabel("Product", { exact: true }).selectOption("table");

  expect((await tableConfigResponse).ok()).toBe(true);
  await expect(page.getByLabel("Product", { exact: true })).toHaveValue(
    "table",
  );
  await expect(page).toHaveURL(/product=table/);
  await expect(page).toHaveURL(/color=table-natural/);
  await expect(page).toHaveURL(/material=table-oak/);
  await expect(page).toHaveURL(/environment=dusk/);

  await page.reload();
  await expect(page.getByLabel("Product", { exact: true })).toHaveValue(
    "table",
  );
  await expect(page).toHaveURL(/product=table/);
});

test("repeated product switching does not crash the showroom", async ({
  page,
}) => {
  await page.goto("/?product=chair");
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
  await expect(page.locator(".product-configurator")).toBeVisible();
});

test("falls back safely when URL product is invalid", async ({ page }) => {
  const productsResponse = page.waitForResponse((response) =>
    response.url().endsWith("/api/products"),
  );

  await page.goto("/?product=invalid");
  const products = await (await productsResponse).json();
  const fallbackProduct = products[0];

  await expect(page.getByLabel("Product", { exact: true })).toHaveValue(
    fallbackProduct.id,
  );
  await expect(page).toHaveURL(new RegExp(`product=${fallbackProduct.id}`));
  await expect(page.locator("canvas")).toBeVisible();
});

test("renders fallback and error state when backend is unavailable", async ({
  page,
}) => {
  await page.route("http://localhost:4100/api/**", (route) => route.abort());

  await page.goto("/");

  await expect(page.locator(".config-loading")).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText(
    "Product list API unavailable",
  );
  await expect(page.getByRole("alert")).toContainText(
    "Product config incomplete or unavailable",
  );
  await expect(page.getByRole("alert")).toContainText(
    "Environment API unavailable",
  );
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.locator("main.showroom-app")).toBeVisible();
});

test("falls back safely when product config response is malformed", async ({
  page,
}) => {
  await page.route("http://localhost:4100/api/products/chair/config", async (route) => {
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

  await page.goto("/?product=chair");

  await expect(page.locator(".config-loading")).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText(
    "Product config incomplete or unavailable",
  );
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.locator("main.showroom-app")).toBeVisible();
});

test("falls back safely when environment response contains an invalid vector", async ({
  page,
}) => {
  await page.route("http://localhost:4100/api/environments", async (route) => {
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

  await page.goto("/?product=chair");

  await expect(page.locator(".config-loading")).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText(
    "Environment API unavailable. Using local fallback.",
  );
  await expect(page.locator("canvas")).toBeVisible();
});
