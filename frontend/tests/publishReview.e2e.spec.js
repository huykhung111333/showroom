/**
 * E2E: Phase 7 publish review workflow — submit (ORG_EDITOR) -> approve
 * (ORG_ADMIN), through the real browser session-cookie + CSRF flow.
 *
 * Provisions its own Organization (publishPolicy=REQUIRE_APPROVAL) and two
 * users via the test-only x-admin-api-key path (SYSTEM_ADMIN), reusing the
 * seeded "chair" product's shared model asset so the draft is publishable
 * without a real upload. Actor login/actions happen through the real login
 * form and page.request (which shares the browser context's cookies), so
 * this exercises the same cookie+CSRF path a real user hits.
 */
import { expect, test } from "./clean-browser.js";
import process from "node:process";
import { assertNoSeriousA11yViolations } from "./a11y.js";

const BACKEND = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const CSRF_COOKIE_NAME = "showroom_csrf";

function uniqueSuffix() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

async function apiKeyFetch(path, options = {}) {
  const res = await fetch(`${BACKEND}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", "x-admin-api-key": "test-admin-key", ...options.headers },
  });
  if (!res.ok) throw new Error(`${path} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

/** Provision an org + ORG_EDITOR + ORG_ADMIN + a submittable product/draft. */
async function provisionReviewFixture() {
  const suffix = uniqueSuffix();
  const org = await apiKeyFetch("/api/admin/organizations", {
    method: "POST",
    body: JSON.stringify({ name: `Review E2E ${suffix}`, publishPolicy: "REQUIRE_APPROVAL" }),
  });

  const password = "e2e-review-password-1";
  const editor = await apiKeyFetch("/api/admin/users", {
    method: "POST",
    body: JSON.stringify({
      email: `editor-${suffix}@example.com`,
      displayName: "Review Editor",
      temporaryPassword: password,
      organizationId: org.id,
      organizationRole: "ORG_EDITOR",
    }),
  });
  const admin = await apiKeyFetch("/api/admin/users", {
    method: "POST",
    body: JSON.stringify({
      email: `admin-${suffix}@example.com`,
      displayName: "Review Admin",
      temporaryPassword: password,
      organizationId: org.id,
      organizationRole: "ORG_ADMIN",
    }),
  });
  const systemEditor = await apiKeyFetch("/api/admin/users", {
    method: "POST",
    body: JSON.stringify({
      email: `sysed-${suffix}@example.com`,
      displayName: "Review System Editor",
      temporaryPassword: password,
      systemRoles: ["SYSTEM_EDITOR"],
    }),
  });

  // Reuse the seeded "chair" product's shared model asset — org actors may
  // reference shared assets in a draft even though they can't mutate them.
  const chair = await apiKeyFetch("/api/admin/products/chair/config");
  const modelAssetId = chair.modelAsset.id;

  return {
    org,
    editor: { ...editor, password },
    admin: { ...admin, password },
    systemEditor: { ...systemEditor, password },
    modelAssetId,
  };
}

async function getCsrfCookie(context) {
  const cookies = await context.cookies();
  return cookies.find((c) => c.name === CSRF_COOKIE_NAME)?.value;
}

// Users provisioned by provisionReviewFixture() are always created with a
// temporaryPassword, so the account system forces a password change on first
// login (historical gap, now closed). Complete that screen
// transparently so this stays a login helper, not a per-test concern.
async function loginAs(page, email, password) {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  await page.goto("/admin");
  await page.getByLabel("Username").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();

  await Promise.race([
    page.locator(".admin-login-screen").waitFor({ state: "hidden", timeout: 10_000 }),
    page.locator(".admin-password-change-screen").waitFor({ state: "visible", timeout: 10_000 }),
  ]);

  const changeScreen = page.locator(".admin-password-change-screen");
  if (await changeScreen.isVisible()) {
    await changeScreen.getByLabel("Temporary password").fill(password);
    await changeScreen.getByLabel("New password", { exact: true }).fill(`${password}-changed`);
    await changeScreen.getByLabel("Confirm new password").fill(`${password}-changed`);
    await changeScreen.getByRole("button", { name: "Change password" }).click();
    await changeScreen.waitFor({ state: "hidden", timeout: 10_000 });
  }
}

async function switchActor(page, context, user) {
  // Stop the authenticated SPA before revoking its cookie. Otherwise in-flight
  // editor/queue requests can race the next navigation and emit misleading
  // 403 resource errors in the clean-browser gate.
  await page.goto(`${BACKEND}/api/health`);
  await context.clearCookies();
  await loginAs(page, user.email, user.password);
}

test("ORG_EDITOR submits for review, ORG_ADMIN approves — product ends up PUBLISHED", async ({ page, context }) => {
  const { editor, admin, modelAssetId } = await provisionReviewFixture();

  // --- ORG_EDITOR: create a product with a valid draft, then submit it ---
  await loginAs(page, editor.email, editor.password);
  const csrf = await getCsrfCookie(context);

  const productName = `Review Product ${uniqueSuffix()}`;
  const createRes = await page.request.post(`${BACKEND}/api/admin/products`, {
    headers: { "X-CSRF-Token": csrf },
    data: { name: productName, modelAssetId },
  });
  expect(createRes.ok()).toBe(true);
  const product = await createRes.json();

  // validateProductDraftForPublish also requires a slug, which POST / doesn't set.
  const draftRes = await page.request.patch(`${BACKEND}/api/admin/products/${encodeURIComponent(product.id)}/draft`, {
    headers: { "X-CSRF-Token": csrf },
    data: { config: { slug: `review-product-${uniqueSuffix()}`, introConfig: { enabled: true, autoPlay: true } } },
  });
  expect(draftRes.ok()).toBe(true);

  await page.goto(`/admin/products/${encodeURIComponent(product.id)}/editor`);
  await page.locator(".pe-skeleton-shell").waitFor({ state: "hidden", timeout: 20_000 }).catch(() => {});
  await page.locator(".pe-topbar").waitFor({ state: "visible", timeout: 20_000 });

  const submitBtn = page.locator(".pe-publish-btn-wrap button");
  await expect(submitBtn).toBeVisible();
  await expect(submitBtn).toHaveText(/Submit for review/i);
  await submitBtn.click();
  await expect(page.locator(".pe-publish-btn-wrap")).toContainText("Awaiting review", { timeout: 10_000 });

  // --- ORG_ADMIN: approve it from the publish-reviews queue ---
  await switchActor(page, context, admin);

  await page.goto("/admin/publish-reviews");
  const row = page.locator("tr", { hasText: product.id });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await assertNoSeriousA11yViolations(page);
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(row).toBeHidden({ timeout: 10_000 });

  // --- Verify: product is now PUBLISHED (via the same admin session) ---
  const configRes = await page.request.get(`${BACKEND}/api/admin/products/${encodeURIComponent(product.id)}/config`);
  const published = await configRes.json();
  expect(published.status).toBe("PUBLISHED");
});

test("ORG_ADMIN rejects with a comment from the queue — the comment reaches the backend", async ({ page, context }) => {
  const { editor, admin, modelAssetId } = await provisionReviewFixture();

  await loginAs(page, editor.email, editor.password);
  const csrf = await getCsrfCookie(context);

  const productName = `Reject Product ${uniqueSuffix()}`;
  const createRes = await page.request.post(`${BACKEND}/api/admin/products`, {
    headers: { "X-CSRF-Token": csrf },
    data: { name: productName, modelAssetId },
  });
  const product = await createRes.json();
  await page.request.patch(`${BACKEND}/api/admin/products/${encodeURIComponent(product.id)}/draft`, {
    headers: { "X-CSRF-Token": csrf },
    data: { config: { slug: `reject-product-${uniqueSuffix()}`, introConfig: { enabled: true, autoPlay: true } } },
  });

  await page.goto(`/admin/products/${encodeURIComponent(product.id)}/editor`);
  await page.locator(".pe-topbar").waitFor({ state: "visible", timeout: 20_000 });
  await page.locator(".pe-publish-btn-wrap button").click();
  await expect(page.locator(".pe-publish-btn-wrap")).toContainText("Awaiting review", { timeout: 10_000 });

  await switchActor(page, context, admin);
  await page.goto("/admin/publish-reviews");
  const row = page.locator("tr", { hasText: product.id });
  await expect(row).toBeVisible({ timeout: 10_000 });

  await row.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Reject" }).click();
  const rejectDialog = page.locator(".admin-dialog");
  await rejectDialog.getByRole("textbox").fill("needs more polish");
  await rejectDialog.getByRole("button", { name: "Reject review" }).click();
  await expect(row).toBeHidden({ timeout: 10_000 });

  const reviewsRes = await page.request.get(`${BACKEND}/api/admin/products/${encodeURIComponent(product.id)}/reviews`);
  const [review] = await reviewsRes.json();
  expect(review.status).toBe("REJECTED");
  expect(review.reviewComment).toBe("needs more polish");
});

test("SYSTEM_EDITOR force-publishes a rejected review from the queue's Override button", async ({ page, context }) => {
  const { editor, admin, systemEditor, modelAssetId } = await provisionReviewFixture();

  await loginAs(page, editor.email, editor.password);
  const csrf = await getCsrfCookie(context);

  const productName = `Override Product ${uniqueSuffix()}`;
  const createRes = await page.request.post(`${BACKEND}/api/admin/products`, {
    headers: { "X-CSRF-Token": csrf },
    data: { name: productName, modelAssetId },
  });
  const product = await createRes.json();
  await page.request.patch(`${BACKEND}/api/admin/products/${encodeURIComponent(product.id)}/draft`, {
    headers: { "X-CSRF-Token": csrf },
    data: { config: { slug: `override-product-${uniqueSuffix()}`, introConfig: { enabled: true, autoPlay: true } } },
  });

  await page.goto(`/admin/products/${encodeURIComponent(product.id)}/editor`);
  await page.locator(".pe-topbar").waitFor({ state: "visible", timeout: 20_000 });
  await page.locator(".pe-publish-btn-wrap button").click();
  await expect(page.locator(".pe-publish-btn-wrap")).toContainText("Awaiting review", { timeout: 10_000 });

  // --- ORG_ADMIN rejects it ---
  await switchActor(page, context, admin);
  await page.goto("/admin/publish-reviews");
  const submittedRow = page.locator("tr", { hasText: product.id });
  await expect(submittedRow).toBeVisible({ timeout: 10_000 });
  await submittedRow.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Reject" }).click();
  await page.locator(".admin-dialog").getByRole("button", { name: "Reject review" }).click();
  await expect(submittedRow).toBeHidden({ timeout: 10_000 });

  // --- SYSTEM_EDITOR force-publishes the rejected review via Override ---
  await switchActor(page, context, systemEditor);
  await page.goto("/admin/publish-reviews");
  await page.getByLabel("Status").selectOption("REJECTED");
  const rejectedRow = page.locator("tr", { hasText: product.id });
  await expect(rejectedRow).toBeVisible({ timeout: 10_000 });
  // A plain reviewer can't act on a REJECTED row; only Override is offered.
  await expect(rejectedRow.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await rejectedRow.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Override publish" }).click();
  await expect(rejectedRow).toBeHidden({ timeout: 10_000 });

  const configRes = await page.request.get(`${BACKEND}/api/admin/products/${encodeURIComponent(product.id)}/config`);
  expect((await configRes.json()).status).toBe("PUBLISHED");
});

test("Showroom mirror: ORG_EDITOR submits for review, ORG_ADMIN approves — showroom ends up PUBLISHED", async ({ page, context }) => {
  const { editor, admin, modelAssetId } = await provisionReviewFixture();

  await loginAs(page, editor.email, editor.password);
  const csrf = await getCsrfCookie(context);

  const showroomName = `Review Showroom ${uniqueSuffix()}`;
  const createRes = await page.request.post(`${BACKEND}/api/admin/showrooms`, {
    headers: { "X-CSRF-Token": csrf },
    data: { name: showroomName },
  });
  expect(createRes.ok()).toBe(true);
  const showroom = await createRes.json();

  // validateShowroomDraftForPublish requires at least one placement.
  const draftRes = await page.request.patch(`${BACKEND}/api/admin/showrooms/${encodeURIComponent(showroom.id)}/draft`, {
    headers: { "X-CSRF-Token": csrf },
    data: {
      config: {
        ...showroom.draft.configSnapshot,
        slug: `review-showroom-${uniqueSuffix()}`,
        placements: [{
          localId: "decoration-1",
          assetId: modelAssetId,
          linkedProductId: null,
          instanceLabel: "Chair",
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          visible: true,
          isInteractive: false,
          editorLocked: false,
        }],
      },
    },
  });
  expect(draftRes.ok()).toBe(true);

  await page.goto(`/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`);

  const submitBtn = page.getByRole("button", { name: /Submit for review/i });
  await expect(submitBtn).toBeVisible({ timeout: 20_000 });
  let patchCount = 0;
  let releaseFirstPatch;
  let markFirstPatchStarted;
  const firstPatchStarted = new Promise((resolve) => { markFirstPatchStarted = resolve; });
  const firstPatchReleased = new Promise((resolve) => { releaseFirstPatch = resolve; });
  const draftRoute = async (route) => {
    if (route.request().method() !== "PATCH") {
      await route.continue();
      return;
    }
    patchCount += 1;
    if (patchCount === 1) {
      markFirstPatchStarted();
      await firstPatchReleased;
    }
    await route.continue();
  };

  try {
    await page.route(`**/api/admin/showrooms/${showroom.id}/draft`, draftRoute);
    await page.getByRole("button", { name: /^Section:/ }).click();
    await page.getByRole("menuitem", { name: "Assets", exact: true }).click();
    const addAsset = page.locator(".v2-library-item").first().getByRole("button", { name: /Add/ });
    await expect(addAsset).toBeVisible({ timeout: 10_000 });
    await addAsset.click();
    await firstPatchStarted;

    await expect(submitBtn).toBeEnabled();
    const reviewResponse = page.waitForResponse((response) =>
      response.request().method() === "POST" && response.url().endsWith(`/api/admin/showrooms/${showroom.id}/reviews`),
    );
    await submitBtn.click();
    releaseFirstPatch();
    expect((await reviewResponse).ok()).toBe(true);
    expect(patchCount).toBe(2);
  } finally {
    releaseFirstPatch?.();
    await page.unroute(`**/api/admin/showrooms/${showroom.id}/draft`, draftRoute);
  }
  await expect(page.getByText("Awaiting review")).toBeVisible({ timeout: 10_000 });

  await switchActor(page, context, admin);

  await page.goto("/admin/publish-reviews");
  const row = page.locator("tr", { hasText: showroom.id });
  await expect(row).toBeVisible({ timeout: 10_000 });
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(row).toBeHidden({ timeout: 10_000 });

  const showroomRes = await page.request.get(`${BACKEND}/api/admin/showrooms/${encodeURIComponent(showroom.id)}`);
  const publishedShowroom = await showroomRes.json();
  expect(publishedShowroom.status).toBe("PUBLISHED");
});
