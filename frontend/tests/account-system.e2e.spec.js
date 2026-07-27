import { expect, test } from "./clean-browser.js";
import process from "node:process";
import { assertNoSeriousA11yViolations } from "./a11y.js";

const BACKEND = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const INITIAL_PASSWORD = "customer-password-123";
const REPLACEMENT_PASSWORD = "customer-password-456";

test("customer profile, avatar, security, library and privacy lifecycle", async ({ browser, page }) => {
  test.setTimeout(180_000);
  const email = `customer-${Date.now()}@example.com`;
  await useEnglish(page);
  await page.goto("/account/register");
  await assertNoSeriousA11yViolations(page);
  await page.getByLabel("Display name").fill("Account Customer");
  await page.getByLabel("Email").fill(email);
  await page.locator("#account-register-password").fill(INITIAL_PASSWORD);
  await page.getByLabel("Confirm password").fill(INITIAL_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  // ACC-002: register() never authenticates — it always shows the same
  // generic "check your email" confirmation, whether the email was new or
  // already registered. Login is not gated on verification.
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await assertNoSeriousA11yViolations(page);
  await loginCustomer(page, email, INITIAL_PASSWORD);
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
  await assertNoSeriousA11yViolations(page);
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
  // Same override as the customer side (see setEnglishProfileLocale): a
  // signed-in STAFF account's saved profile locale ("vi" for this seeded
  // test admin) wins over the browser toggle, and it flips the *entire*
  // admin shell (i18next is a single global instance) the instant this page
  // mounts — before this test's own actions can run. So this step must use
  // locale-independent selectors, not English text, since by the time it
  // runs the UI may already be in Vietnamese.
  await page.locator("#staff-profile-locale").selectOption("en");
  await page.locator('form.admin-profile-workspace button[type="submit"]').click();
  await expect(page.locator(".admin-success")).toBeVisible();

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

test("ACC-002: registering an already-used email does not leak that fact, and the verification link verifies the account", async ({ page }) => {
  const email = `customer-verify-${Date.now()}@example.com`;
  await useEnglish(page);

  await registerCustomer(page, email, INITIAL_PASSWORD, "Verify Flow");
  const firstMessage = await page.locator(".account-auth-card p").last().textContent();
  // Captured before the second (duplicate) registration below, which sends
  // a different email (an "already exists" notice, no link) to the same
  // address — the diagnostic endpoint only surfaces the latest one sent.
  const verifyUrl = await lastEmailLinkFor(page, email, "Verify your email");

  // Registering the same email again must produce the identical outcome —
  // no distinct "already registered" error, no session.
  await registerCustomer(page, email, "a-completely-different-password", "Verify Flow Two");
  const secondMessage = await page.locator(".account-auth-card p").last().textContent();
  expect(secondMessage).toBe(firstMessage);
  expect(page.url()).not.toMatch(/\/account$/);

  await page.goto(verifyUrl);
  await assertNoSeriousA11yViolations(page);
  await expect(page.getByText("Your email is verified. You can sign in normally.")).toBeVisible();

  // The token is single-use: visiting the same link again must not re-verify.
  await page.goto(verifyUrl);
  await expect(page.getByText(/invalid or has expired/)).toBeVisible();

  await loginCustomer(page, email, INITIAL_PASSWORD);
});

test("ACC-003: forgot-password issues a reset link that revokes existing sessions", async ({ page }) => {
  const email = `customer-reset-${Date.now()}@example.com`;
  const newPassword = "reset-flow-new-password";
  await useEnglish(page);
  await registerCustomer(page, email, INITIAL_PASSWORD, "Reset Flow");
  await loginCustomer(page, email, INITIAL_PASSWORD);
  // A signed-in customer's saved profile locale (default "vi" for a fresh
  // account) overrides the browser-local language toggle on every
  // authenticated page load (see applyProfilePreferences) — sync it to
  // English once so the rest of this test's text assertions stay stable.
  await setEnglishProfileLocale(page);

  await page.goto("/account/forgot-password");
  await assertNoSeriousA11yViolations(page);
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/check your inbox for a reset link/)).toBeVisible();

  const resetUrl = await lastEmailLinkFor(page, email, "Reset your password");
  await page.goto(resetUrl);
  await assertNoSeriousA11yViolations(page);
  await page.locator("#newPassword").fill(newPassword);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText("Password updated. Please sign in with your new password.")).toBeVisible();

  // The session that was active before the reset must be revoked.
  await page.goto("/account/security");
  await expect(page.getByRole("heading", { name: "Sign in to manage security" })).toBeVisible();

  await loginCustomer(page, email, newPassword);
});

test("ACC-004: account closure purges personal data, revokes the session, and blocks re-entry", async ({ page }) => {
  const email = `customer-close-${Date.now()}@example.com`;
  await useEnglish(page);
  await registerCustomer(page, email, INITIAL_PASSWORD, "Closure Flow");
  await loginCustomer(page, email, INITIAL_PASSWORD);
  // See ACC-003 above: the saved profile locale overrides the browser
  // toggle once signed in.
  await setEnglishProfileLocale(page);

  await page.goto("/account/privacy");
  await page.getByRole("button", { name: "Close my account" }).click();
  await assertNoSeriousA11yViolations(page);
  await page.getByLabel("Confirm your current password").fill("the-wrong-password");
  await page.getByRole("button", { name: "Permanently close my account" }).click();
  await expect(page.getByText("The current password is incorrect.")).toBeVisible();

  await page.getByLabel("Confirm your current password").fill(INITIAL_PASSWORD);
  await page.getByRole("button", { name: "Permanently close my account" }).click();
  await expect(page.getByRole("heading", { name: "Your account has been closed" })).toBeVisible();
  await assertNoSeriousA11yViolations(page);

  await page.goto("/account/security");
  await expect(page.getByRole("heading", { name: "Sign in to manage security" })).toBeVisible();

  const loginAfterClose = await page.request.post(`${BACKEND}/api/account/auth/login`, {
    data: { email, password: INITIAL_PASSWORD },
  });
  expect(loginAfterClose.status()).toBe(401);
});

async function registerCustomer(page, email, password, displayName) {
  await page.goto("/account/register");
  await page.getByLabel("Display name").fill(displayName);
  await page.getByLabel("Email").fill(email);
  await page.locator("#account-register-password").fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
}

// Reads the link the EMAIL_PROVIDER=log adapter captured for `email` via the
// NODE_ENV=test-only diagnostic endpoint (see server.js) — there is no real
// email provider wired in yet.
async function lastEmailLinkFor(page, email, subject) {
  const response = await page.request.get(`${BACKEND}/api/__test__/last-email`, { params: { to: email } });
  expect(response.ok()).toBe(true);
  const body = await response.json();
  if (subject) expect(body.subject).toBe(subject);
  const [url] = body.text.match(/https?:\/\/\S+/);
  return url;
}

async function setEnglishProfileLocale(page) {
  await page.goto("/account/profile");
  await page.locator("#profile-locale").selectOption("en");
  await page.locator(".account-profile-actions button").last().click();
  await expect(page.getByRole("status").filter({ hasText: "Profile saved." })).toBeVisible();
}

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
