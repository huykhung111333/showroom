/**
 * Playwright smoke tests for the public Showroom V2 viewer (/showrooms/:id).
 *
 * NOTE: Pointer lock cannot be acquired in headless Playwright (browser security
 * requires a real user gesture). Tests therefore do not assert on .v2-crosshair
 * appearance. Movement, hover-label, and relock-prompt behavior are verified via
 * unit tests in tests/viewerStore.test.js instead.
 */

import { expect, test } from "@playwright/test";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const headers = { "x-admin-api-key": "test-admin-key" };

// ── Shared state ───────────────────────────────────────────────────────────────

let showroomId;

// ── Setup / teardown ──────────────────────────────────────────────────────────

test.beforeAll(async ({ request }) => {
  // Create and publish a minimal showroom (no placements) for viewer tests.
  const created = await request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name: "Viewer E2E Showroom" },
  });
  expect(created.ok(), `create showroom: ${await created.text()}`).toBe(true);
  const showroom = await created.json();
  showroomId = showroom.id;

  const published = await request.patch(
    `${API_BASE_URL}/api/admin/showrooms/${showroomId}/publish`,
    { headers },
  );
  expect(published.ok(), `publish showroom: ${await published.text()}`).toBe(true);
});

test.afterAll(async ({ request }) => {
  if (showroomId) {
    await request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroomId}`, {
      headers,
      timeout: 5_000,
    });
  }
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function ignoreKnownConsoleErrors(page) {
  const errors = [];
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    // SwiftShader (headless CI) rejects this GLSL constant assignment — not our code.
    if (text.includes("CUBEUV_TEXEL_HEIGHT")) return;
    // THREE.Clock deprecation — upstream R3F issue, not our code.
    if (text.includes("THREE.Clock")) return;
    errors.push(text);
  });
  return errors;
}

function trackFailedResponses(page, { allowPatterns = [] } = {}) {
  const failures = [];
  page.on("response", (response) => {
    if (response.status() < 400) return;
    if (allowPatterns.some((p) => response.url().includes(p))) return;
    failures.push(`${response.status()} ${response.url()}`);
  });
  return failures;
}

// ── Tests ──────────────────────────────────────────────────────────────────────

test("published showroom loads and shows enter hint, collision button, and share button", async ({ page }) => {
  test.setTimeout(60_000);

  const consoleErrors = ignoreKnownConsoleErrors(page);
  const failedResponses = trackFailedResponses(page);

  // Wait for the showroom API to respond before asserting UI
  const showroomApiResponse = page.waitForResponse(
    (r) => r.url().includes(`/api/showrooms/${showroomId}`) && r.request().method() === "GET",
    { timeout: 15_000 },
  );

  await page.goto(`/showrooms/${showroomId}`);
  const apiResponse = await showroomApiResponse;
  expect(apiResponse.ok()).toBe(true);

  // Showroom name injected into document title
  await expect(page).toHaveTitle(/Viewer E2E Showroom/, { timeout: 10_000 });

  // Enter hint visible on load (pointer not locked — headless can't lock)
  await expect(page.locator(".v2-enter-hint")).toBeVisible({ timeout: 10_000 });

  // Top bar visible with showroom name centred
  await expect(page.locator(".v2-top-bar")).toBeVisible({ timeout: 10_000 });
  const titleText = await page.locator(".v2-top-bar-title").textContent();
  expect(titleText?.trim()).toBe("Viewer E2E Showroom");

  // Collision toggle — icon button with accessible label, no raw text
  await expect(page.locator(".v2-collision-btn")).toBeVisible();
  const collisionLabel = await page.locator(".v2-collision-btn").getAttribute("aria-label");
  expect(collisionLabel).toMatch(/collision (on|off|enabled|disabled)/i);

  // Share button visible
  await expect(page.locator(".v2-share-btn")).toBeVisible();

  // Back-to-showrooms link visible when not pointer-locked (headless never locks)
  await expect(page.locator(".v2-back-link")).toBeVisible();
  await expect(page.locator(".v2-back-link")).toHaveAttribute("href", "/showrooms");

  // OG meta tags injected
  const ogTitle = await page.evaluate(() =>
    document.querySelector('meta[property="og:title"]')?.getAttribute("content"),
  );
  expect(ogTitle).toBe("Viewer E2E Showroom");

  // Viewer shell carries data-space-type so CSS can apply space-specific backgrounds
  const spaceType = await page.locator(".v2-viewer-shell").getAttribute("data-space-type");
  expect(spaceType).toBeTruthy();
  expect(["BOUNDED_ROOM", "INFINITE_STUDIO", "TEMPLATE"]).toContain(spaceType);

  expect(failedResponses, `failed HTTP responses: ${failedResponses}`).toEqual([]);
  expect(consoleErrors, `console errors: ${consoleErrors}`).toEqual([]);
});

test("nonexistent showroom shows error state", async ({ page }) => {
  test.setTimeout(30_000);

  await page.goto("/showrooms/nonexistent-id-00000000");

  // Error status visible (either v2-viewer-status--error or text contains "not available")
  await expect(
    page.locator(".v2-viewer-status--error, .v2-viewer-status"),
  ).toBeVisible({ timeout: 10_000 });

  const text = await page.locator(".v2-viewer-status--error, .v2-viewer-status").textContent();
  expect(text).toMatch(/not available|unable to load/i);
});

test("empty showroom shows empty-state hint", async ({ page }) => {
  test.setTimeout(60_000);

  const consoleErrors = ignoreKnownConsoleErrors(page);
  const failedResponses = trackFailedResponses(page);

  // The beforeAll showroom has no placements — it should trigger BUG-021 fix.
  await page.goto(`/showrooms/${showroomId}`);

  // Wait for API response so the viewer has initialised
  await page.waitForResponse(
    (r) => r.url().includes(`/api/showrooms/${showroomId}`) && r.request().method() === "GET",
    { timeout: 15_000 },
  );

  // Empty hint should be visible when pointer is not locked and placements = 0
  await expect(page.locator(".v2-empty-hint")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".v2-empty-hint")).toContainText(/empty/i);

  // Back link should point to /showrooms
  await expect(page.locator(".v2-empty-hint a")).toHaveAttribute("href", "/showrooms");

  expect(failedResponses, `failed HTTP responses: ${failedResponses}`).toEqual([]);
  expect(consoleErrors, `console errors: ${consoleErrors}`).toEqual([]);
});
