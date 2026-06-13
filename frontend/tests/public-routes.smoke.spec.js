import { expect, test } from "@playwright/test";

test("landing and product list render published products", async ({ page }) => {
  const moduleRequests = [];
  page.on("request", (request) => moduleRequests.push(request.url()));

  await page.goto("/");

  await expect(page.getByRole("heading", { name: /Products worth experiencing/i })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Published products" })).toBeVisible();
  await expect(page.locator(".product-card")).toHaveCount(2);
  expect(moduleRequests.some((url) => url.includes("/src/ShowroomBootstrap.jsx"))).toBe(false);
  expect(moduleRequests.some((url) => url.includes("/src/admin/"))).toBe(false);

  await page.getByRole("link", { name: "Products", exact: true }).click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("heading", { name: "Explore our products" })).toBeVisible();
  await expect(page.locator(".product-card")).toHaveCount(2);
});

test("product detail links to its 3D showroom", async ({ page }) => {
  await page.goto("/products/chair");

  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
  await expect(page.locator(".product-detail-description")).not.toBeEmpty();
  await expect(page.getByRole("link", { name: "Explore in 3D" })).toHaveAttribute(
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
