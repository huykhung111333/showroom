import { expect, test } from "@playwright/test";

test("landing and product list render published products", async ({ page }) => {
  const moduleRequests = [];
  page.on("request", (request) => moduleRequests.push(request.url()));

  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Interactive 3D Product Experiences" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "A clearer way to present every detail." })).toBeVisible();
  await expect(page.locator(".public-landing-product-card")).toHaveCount(2);
  expect(moduleRequests.some((url) => url.includes("/src/ShowroomBootstrap.jsx"))).toBe(false);
  expect(moduleRequests.some((url) => url.includes("/src/admin/"))).toBe(false);

  await page.getByRole("link", { name: "Products", exact: true }).click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("heading", { name: "Explore our products" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Products", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByLabel("Breadcrumb")).toContainText("Home");
  await expect(page.locator(".public-catalog-card")).toHaveCount(2);
  await expect(page.getByRole("link", { name: /View product/ })).toHaveCount(2);
});

test("landing page shows both CTAs, a showrooms rail, and hero search", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("link", { name: /Khám phá sản phẩm/ })).toHaveAttribute("href", "/products");
  await expect(page.getByRole("link", { name: /Khám phá showroom/ })).toHaveAttribute("href", "/showrooms");
  await expect(page.getByRole("heading", { name: "Walk through multi-product spaces." })).toBeVisible();

  await page.getByLabel("Search products").fill("chair");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page).toHaveURL(/\/products\?q=chair$/);
  await expect(page.locator(".public-catalog-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
});

test("catalog leads to a product detail page, then into the 3D viewer", async ({ page }) => {
  const configRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/config")) configRequests.push(request.url());
  });

  await page.goto("/products");
  await page.getByRole("link", { name: /Modern Chair.*View product/ }).click();
  await expect(page).toHaveURL(/\/products\/chair$/);
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
  await expect(page.getByText("Demo showroom product")).toBeVisible();
  await expect(page.locator(".pd-media .pv-gallery")).toBeVisible();
  await expect(page.locator(".pd-media .pv-gallery img")).toHaveAttribute("src", /images\/chair-gallery\.png/);
  await expect(page.locator(".public-product-viewer")).toHaveCount(0);
  expect(configRequests.length).toBe(0);

  await page.getByRole("link", { name: "Xem trong không gian 3D" }).click();
  await expect(page).toHaveURL(/\/products\/chair\/view$/);
  await expect(page.locator(".public-product-viewer")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".public-product-viewer .pv-info-heading")).toContainText("Demo showroom product");
  await expect(page.locator(".public-product-viewer .pv-gallery")).toBeVisible();
  await expect(page.locator(".public-product-viewer .pv-gallery-frame img")).toHaveAttribute("src", /images\/chair-gallery\.png/);
});

test("legacy showroom URL redirects to product detail without losing configuration query params", async ({
  page,
}) => {
  await page.goto("/?product=chair&color=black&material=matte&environment=dusk");

  await expect(page).toHaveURL(
    /\/products\/chair\?color=black&material=matte&environment=dusk$/,
  );
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
});

test("legacy singular /showroom/:id URL redirects to /products/:id preserving query params", async ({
  page,
}) => {
  await page.goto("/showroom/chair?color=black&material=matte&environment=dusk");

  await expect(page).toHaveURL(
    /\/products\/chair\?color=black&material=matte&environment=dusk$/,
  );
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
});

test("public routes show an error state when the public API is unavailable", async ({
  page,
}) => {
  await page.route("**/api/products", (route) => route.abort());
  await page.goto("/products");

  await expect(page.getByRole("alert")).toContainText("Unable to load products");
});

test("product catalog search filters client-side and reflects in the URL", async ({ page }) => {
  const productRequests = [];
  page.on("request", (request) => {
    if (/\/api\/products(\?|$)/.test(request.url())) productRequests.push(request.url());
  });

  await page.goto("/products");
  await expect(page.locator(".public-catalog-card")).toHaveCount(2);
  const requestsAfterLoad = productRequests.length;

  await page.getByLabel("Search products").fill("chair");
  await expect(page).toHaveURL(/\?q=chair$/);
  await expect(page.locator(".public-catalog-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
  expect(productRequests.length).toBe(requestsAfterLoad);

  await page.getByLabel("Search products").fill("no-such-product-xyz");
  await expect(page.locator(".public-catalog-card")).toHaveCount(0);
  await expect(page.getByText("No products match your search.")).toBeVisible();

  await page.goto("/products?q=chair");
  await expect(page.locator(".public-catalog-card")).toHaveCount(1);
  await expect(page.getByLabel("Search products")).toHaveValue("chair");
});
