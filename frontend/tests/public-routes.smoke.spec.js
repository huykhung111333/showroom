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
  await expect(page.locator(".product-card")).toHaveCount(2);
  await expect(page.getByRole("link", { name: /View details/ })).toHaveCount(2);
});

test("catalog leads to product detail and then to its 3D showroom", async ({ page }) => {
  await page.goto("/products");
  await page.getByRole("link", { name: /Modern Chair.*View details/ }).click();
  await expect(page).toHaveURL(/\/products\/chair$/);

  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
  await expect(page.locator(".product-detail-description")).not.toBeEmpty();
  await expect(page.getByLabel("Breadcrumb")).toContainText("Products");
  await expect(page.getByLabel("Breadcrumb")).toContainText("Modern Chair");
  await expect(page.getByRole("link", { name: "Enter showroom" })).toHaveAttribute(
    "href",
    "/showroom/chair",
  );
});

test("legacy showroom URL redirects without losing configuration query params", async ({
  page,
}) => {
  await page.goto("/?product=chair&color=black&material=matte&environment=dusk");

  await expect(page).toHaveURL(
    /\/showroom\/chair\?color=black&material=matte&environment=dusk$/,
  );
  await expect(page.locator("main.showroom-app")).toBeVisible();
});

test("public routes show an error state when the public API is unavailable", async ({
  page,
}) => {
  await page.route("**/api/products", (route) => route.abort());
  await page.goto("/products");

  await expect(page.getByRole("alert")).toContainText("Unable to load products");
});
