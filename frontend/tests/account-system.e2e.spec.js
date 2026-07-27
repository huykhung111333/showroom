import { expect, test } from "./clean-browser.js";
import process from "node:process";

const BACKEND = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const INITIAL_PASSWORD = "customer-password-123";
const REPLACEMENT_PASSWORD = "customer-password-456";

test("customer profile, avatar, security, library and privacy lifecycle", async ({ browser, page }) => {
  test.setTimeout(180_000);
  const email = `customer-${Date.now()}@example.com`;
  await useEnglish(page);
  await page.goto("/account/register");
  await page.getByLabel("Display name").fill("Account Customer");
  await page.getByLabel("Email").fill(email);
  await page.locator("#account-register-password").fill(INITIAL_PASSWORD);
  await page.getByLabel("Confirm password").fill(INITIAL_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: /Welcome, Account Customer/ })).toBeVisible();

  await page.getByRole("link", { name: "Open profile" }).click();
  await expect(page).toHaveURL(/\/account\/profile$/);
  await expect(page.locator(".account-profile h1")).toBeVisible();
  await page.locator("#profile-displayName").fill("Updated Customer");
  await page.locator("#profile-locale").selectOption("en");
  await page.locator("#profile-timezone").fill("Asia/Ho_Chi_Minh");
  await page.locator('.account-profile-history input[type="checkbox"]').check();
  await page.locator(".account-profile-actions button").last().click();
  await expect(page.getByRole("status").filter({ hasText: "Profile saved." })).toBeVisible();

  const avatarBuffer = await page.screenshot({ type: "png" });
  await page.locator('input[type="file"]').setInputFiles({
    name: "avatar.png",
    mimeType: "image/png",
    buffer: avatarBuffer,
  });
  await page.getByRole("button", { name: "Save avatar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Avatar updated." })).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await page.locator('input[type="file"]').setInputFiles({
    name: "replacement.png",
    mimeType: "image/png",
    buffer: avatarBuffer,
  });
  await page.getByRole("button", { name: "Save avatar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Avatar updated." })).toBeVisible();

  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove avatar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Avatar updated." })).toBeVisible();

  await page.goto("/products/chair");
  const favoriteButton = page.getByRole("button", { name: "Add to favorites" });
  await expect(favoriteButton).toBeVisible();
  await favoriteButton.click();
  await expect(page.getByRole("button", { name: "Remove from favorites" })).toBeVisible();

  const recentWrite = page.waitForResponse((response) => response.request().method() === "PUT" && response.url().includes("/api/account/recently-viewed/products/"));
  await page.goto("/products/chair/view");
  await expect(page.locator(".public-product-viewer")).toBeVisible({ timeout: 30_000 });
  expect((await recentWrite).status()).toBe(204);

  await page.goto("/account/favorites");
  await expect(page.getByRole("heading", { name: "Your favorites" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Modern Chair" })).toBeVisible();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("status")).toContainText("Removed from favorites.");

  await page.goto("/account/recently-viewed");
  await expect(page.getByRole("link", { name: "Modern Chair" })).toBeVisible();

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await useEnglish(otherPage);
  await loginCustomer(otherPage, email, INITIAL_PASSWORD);

  await page.goto("/account/security");
  await expect(page.locator(".account-session-item")).toHaveCount(2);
  await page.getByRole("button", { name: "Revoke all other sessions" }).click();
  const revokeDialog = page.getByRole("dialog", { name: "Confirm security action" });
  await revokeDialog.getByRole("button", { name: "Revoke all other sessions" }).click();
  await expect(page.getByRole("status")).toContainText("All other sessions were revoked.");
  await expect.poll(async () => (await other.request.get(`${BACKEND}/api/account/me`)).status()).toBe(401);
  await other.close();

  await page.getByLabel("Current password").fill(INITIAL_PASSWORD);
  await page.getByLabel("New password", { exact: true }).fill(REPLACEMENT_PASSWORD);
  await page.getByLabel("Confirm new password").fill(REPLACEMENT_PASSWORD);
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page.getByRole("status")).toContainText("Password changed.");

  await page.goto("/account/privacy");
  await page.getByRole("button", { name: "Clear saved history" }).click();
  await page.getByRole("dialog", { name: "Clear saved history?" }).getByRole("button", { name: "Clear saved history" }).click();
  await expect(page.getByRole("status")).toContainText("Existing recent history was deleted.");
  await page.goto("/account/recently-viewed");
  await expect(page.getByText("No recent views are stored.")).toBeVisible();

  await page.goto("/account/privacy");
  await page.getByRole("button", { name: "Disable and delete history" }).click();
  await page.getByRole("dialog", { name: "Disable viewing history?" }).getByRole("button", { name: "Disable and delete history" }).click();
  await expect(page.getByRole("status")).toContainText("History recording was disabled");
});

test("staff session cannot enter the customer account surface", async ({ page }) => {
  await useEnglish(page);
  await page.goto("/admin");
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-login-screen").waitFor({ state: "hidden" });

  await page.goto("/admin/profile");
  const staffAvatar = page.locator(".admin-avatar-editor");
  await expect(staffAvatar).toBeVisible();
  const avatarBuffer = await page.screenshot({ type: "png" });
  await staffAvatar.locator('input[type="file"]').setInputFiles({
    name: "staff-avatar.png",
    mimeType: "image/png",
    buffer: avatarBuffer,
  });
  await staffAvatar.getByRole("button", { name: "Save avatar" }).click();
  await expect(staffAvatar.getByRole("status")).toContainText("Avatar updated.");

  page.once("dialog", (dialog) => dialog.accept());
  await staffAvatar.locator('input[type="file"]').setInputFiles({
    name: "staff-replacement.png",
    mimeType: "image/png",
    buffer: avatarBuffer,
  });
  await staffAvatar.getByRole("button", { name: "Save avatar" }).click();
  await expect(staffAvatar.getByRole("status")).toContainText("Avatar updated.");

  page.once("dialog", (dialog) => dialog.accept());
  await staffAvatar.getByRole("button", { name: "Remove avatar" }).click();
  await expect(staffAvatar.getByRole("status")).toContainText("Avatar updated.");

  await page.goto("/account");
  await expect(page.getByText("This sign-in belongs to a staff account.")).toBeVisible();
});

async function loginCustomer(page, email, password) {
  await page.goto("/account/login");
  await page.getByLabel("Email").fill(email);
  await page.locator("#account-login-password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}

async function useEnglish(page) {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
}
