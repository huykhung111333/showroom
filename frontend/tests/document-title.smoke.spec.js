import { expect, test } from "./clean-browser.js";

test("public routes keep localized titles current and expose the favicon set", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Showroom 3D | Sản phẩm và không gian tương tác");

  const iconHrefs = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((links) => links.map((link) => link.href));
  expect(iconHrefs).toHaveLength(4);
  for (const href of iconHrefs) {
    const response = await page.request.get(href);
    expect(response.ok(), `favicon request failed: ${href}`).toBe(true);
  }

  await page.goto("/products");
  await expect(page).toHaveTitle("Sản phẩm | Showroom 3D");

  await page.getByTestId("language-switcher").getByRole("button", { name: "EN" }).click();
  await expect(page).toHaveTitle("Products | Showroom 3D");

  await page.goto("/products/chair");
  await expect(page).toHaveTitle("Modern Chair | Showroom 3D");

  await page.goto("/route-that-does-not-exist");
  await expect(page).toHaveTitle("Page not found | Showroom 3D");
});

test("account and Admin use distinct professional title suffixes", async ({ page, expectConsoleError }) => {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  expectConsoleError("Failed to load resource: the server responded with a status of 401 (Unauthorized)");
  expectConsoleError("Failed to load resource: the server responded with a status of 401 (Unauthorized)");

  await page.goto("/account/login");
  await expect(page).toHaveTitle("Sign in | Showroom 3D");

  await page.goto("/admin/products");
  await expect(page).toHaveTitle("Admin sign in | Showroom Admin");
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".admin-login-screen")).toBeHidden();
  await expect(page).toHaveTitle("Products | Showroom Admin");
});
