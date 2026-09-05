/**
 * Playwright smoke tests for the public Showroom V2 viewer (/showrooms/:id/enter).
 *
 * NOTE: Pointer lock cannot be acquired in headless Playwright (browser security
 * requires a real user gesture). Tests therefore do not assert on .v2-crosshair
 * appearance. Movement, product-highlight, and relock-prompt behavior are verified via
 * unit tests in tests/viewerStore.test.js instead.
 */

import { expect, test } from "./clean-browser.js";
import AxeBuilder from "@axe-core/playwright";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const headers = { "x-admin-api-key": "test-admin-key" };

// ── Shared state ───────────────────────────────────────────────────────────────

let showroomId;
let interactionShowroomId;
let emptyShowroomId;
let emptyPreviewToken;
let chairProductId;

// ── Setup / teardown ──────────────────────────────────────────────────────────

test.beforeAll(async ({ request }) => {
  // Showroom A: needs >=1 placement to pass publish validation - showrooms
  // cannot be published with zero placements (MISSING_PLACEMENTS in
  // showroomService.js, an intentional rule, not a bug). Reuses the seeded
  // "chair" product's model asset.
  const chairProduct = await request.get(`${API_BASE_URL}/api/products/chair`);
  expect(chairProduct.ok(), `fetch chair product: ${await chairProduct.text()}`).toBe(true);
  const { id, modelAsset } = await chairProduct.json();
  chairProductId = id;

  const created = await request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name: "Viewer E2E Showroom" },
  });
  expect(created.ok(), `create showroom: ${await created.text()}`).toBe(true);
  const showroom = await created.json();
  showroomId = showroom.id;

  const draftPatch = await request.patch(
    `${API_BASE_URL}/api/admin/showrooms/${showroomId}/draft`,
    {
      headers,
      data: {
        config: {
          ...showroom.draft.configSnapshot,
          placements: [
            {
              localId: "placement-1",
              assetId: modelAsset.id,
              position: [0, 0, 0],
              rotation: [0, 0, 0],
              scale: [1, 1, 1],
              visible: true,
              isInteractive: true,
              linkedProductId: chairProductId,
            },
          ],
        },
        version: showroom.draft.version,
      },
    },
  );
  expect(draftPatch.ok(), `save draft placement: ${await draftPatch.text()}`).toBe(true);

  // Matches publishShowroomEditor's real method in adminApi.js (the actual
  // Admin UI "Publish" button) - the backend route is router.post(...), not
  // patch. This test previously used PATCH, which 404s against that route.
  const published = await request.post(
    `${API_BASE_URL}/api/admin/showrooms/${showroomId}/publish`,
    { headers },
  );
  expect(published.ok(), `publish showroom: ${await published.text()}`).toBe(true);

  const interactionCreated = await request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name: "Viewer Interaction E2E Showroom" },
  });
  expect(interactionCreated.ok(), `create interaction showroom: ${await interactionCreated.text()}`).toBe(true);
  const interactionShowroom = await interactionCreated.json();
  interactionShowroomId = interactionShowroom.id;
  const interactionDraftPatch = await request.patch(
    `${API_BASE_URL}/api/admin/showrooms/${interactionShowroomId}/draft`,
    {
      headers,
      data: {
        config: {
          ...interactionShowroom.draft.configSnapshot,
          roomConfig: {
            ...interactionShowroom.draft.configSnapshot.roomConfig,
            navigation: {
              mode: "guided_waypoints",
              markerOcclusionBehavior: "always_visible",
              waypoints: [
                { id: "waypoint-entry", position: [0, 0, 6], facingYaw: 0, label: "Entry", isEntry: true, connectsTo: ["waypoint-next"] },
                { id: "waypoint-next", position: [4, 0, 0], facingYaw: 0, label: "Next stop", isEntry: false, connectsTo: ["waypoint-entry"] },
              ],
            },
          },
          placements: [
            { localId: "linked-product", assetId: modelAsset.id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [3, 3, 3], visible: true, isInteractive: true, linkedProductId: chairProductId },
            { localId: "legacy-decoration", assetId: modelAsset.id, position: [-3, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, isInteractive: true, linkedProductId: null },
            { localId: "explicit-decoration", assetId: modelAsset.id, position: [3, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, isInteractive: false, linkedProductId: null },
          ],
        },
        version: interactionShowroom.draft.version,
      },
    },
  );
  expect(interactionDraftPatch.ok(), `save interaction fixture: ${await interactionDraftPatch.text()}`).toBe(true);
  const interactionPublished = await request.post(
    `${API_BASE_URL}/api/admin/showrooms/${interactionShowroomId}/publish`,
    { headers },
  );
  expect(interactionPublished.ok(), `publish interaction fixture: ${await interactionPublished.text()}`).toBe(true);
  const publicInteractionResponse = await request.get(`${API_BASE_URL}/api/showrooms/${interactionShowroomId}`);
  expect(publicInteractionResponse.ok(), `fetch interaction fixture: ${await publicInteractionResponse.text()}`).toBe(true);
  const publicInteractionShowroom = await publicInteractionResponse.json();
  expect(publicInteractionShowroom.placements.filter((placement) => placement.linkedProductId)).toHaveLength(1);
  expect(publicInteractionShowroom.roomConfig?.navigation?.mode).toBe("guided_waypoints");
  expect(publicInteractionShowroom.roomConfig?.navigation?.waypoints).toHaveLength(2);

  // Showroom B: intentionally left as a 0-placement draft, never published -
  // publishing an empty showroom is disallowed by design (see above). Reached
  // through its draft preview token instead, which returns the working-copy
  // snapshot regardless of live publish status (see docs/PROJECT.md,
  // "Public showroom behavior").
  const emptyCreated = await request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name: "Empty Viewer E2E Showroom" },
  });
  expect(emptyCreated.ok(), `create empty showroom: ${await emptyCreated.text()}`).toBe(true);
  const emptyShowroom = await emptyCreated.json();
  emptyShowroomId = emptyShowroom.id;
  emptyPreviewToken = emptyShowroom.draft.previewToken;
});

test.afterAll(async ({ request }) => {
  if (showroomId) {
    // Only DRAFT/ARCHIVED showrooms can be deleted - this one was published
    // in beforeAll, so archive it first (never triggered before this fix,
    // since publish itself always failed earlier due to the PATCH/POST bug).
    await request.post(`${API_BASE_URL}/api/admin/showrooms/${showroomId}/status`, {
      headers,
      data: { status: "ARCHIVED" },
    });
    await request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroomId}`, {
      headers,
      timeout: 5_000,
    });
  }
  if (interactionShowroomId) {
    await request.post(`${API_BASE_URL}/api/admin/showrooms/${interactionShowroomId}/status`, {
      headers,
      data: { status: "ARCHIVED" },
    });
    await request.delete(`${API_BASE_URL}/api/admin/showrooms/${interactionShowroomId}`, {
      headers,
      timeout: 5_000,
    });
  }
  if (emptyShowroomId) {
    await request.delete(`${API_BASE_URL}/api/admin/showrooms/${emptyShowroomId}`, {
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

async function hoverCanvasCandidate(page, fractions, visibleSelector) {
  const canvas = page.locator("canvas");
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  for (const [xFraction, yFraction] of fractions) {
    const point = {
      x: box.x + box.width * xFraction,
      y: box.y + box.height * yFraction,
    };
    await page.mouse.move(point.x, point.y);
    await page.waitForTimeout(20);
    if (await page.locator(visibleSelector).isVisible()) return point;
  }
  throw new Error(`Could not find ${visibleSelector} at the expected canvas positions`);
}

// ── Tests ──────────────────────────────────────────────────────────────────────

test("published showroom loads and shows top bar, back link, and share button", async ({ page }) => {
  test.setTimeout(60_000);

  const consoleErrors = ignoreKnownConsoleErrors(page);
  const failedResponses = trackFailedResponses(page);

  // Wait for the showroom API to respond before asserting UI
  const showroomApiResponse = page.waitForResponse(
    (r) => r.url().includes(`/api/showrooms/${showroomId}`) && r.request().method() === "GET",
    { timeout: 15_000 },
  );

  // /showrooms/:id is the Detail page now; the FPS viewer lives at /enter.
  await page.goto(`/showrooms/${showroomId}/enter`);
  const apiResponse = await showroomApiResponse;
  expect(apiResponse.ok()).toBe(true);

  await expect(page).toHaveTitle("Tham quan: Viewer E2E Showroom | Showroom 3D", { timeout: 10_000 });

  // Top bar visible with showroom name centred
  await expect(page.locator(".v2-top-bar")).toBeVisible({ timeout: 10_000 });
  const titleText = await page.locator(".v2-top-bar-title").textContent();
  expect(titleText?.trim()).toBe("Viewer E2E Showroom");

  // Share and Fullscreen buttons both use .v2-share-btn - target by
  // accessible name to avoid a strict-mode locator collision.
  await expect(page.getByRole("button", { name: "Chia sẻ" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Toàn màn hình" })).toBeVisible();

  // Back link now points to the Detail page, not the Catalog.
  await expect(page.locator(".v2-back-link")).toBeVisible();
  await expect(page.locator(".v2-back-link")).toHaveAttribute("href", `/showrooms/${showroomId}`);

  // Viewer shell carries data-space-type so CSS can apply space-specific backgrounds
  const spaceType = await page.locator(".v2-viewer-shell").getAttribute("data-space-type");
  expect(spaceType).toBeTruthy();
  expect(["BOUNDED_ROOM", "INFINITE_STUDIO", "TEMPLATE"]).toContain(spaceType);

  // A centered absolute title has no safe horizontal space between the back
  // link and both actions on a narrow phone. Hide only that redundant label;
  // the document title still carries the showroom name.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".v2-top-bar-title")).toBeHidden();
  const mobileActions = page.locator(".v2-share-btn");
  await expect(mobileActions).toHaveCount(3);
  await expect(mobileActions.first()).toBeVisible();
  await expect(mobileActions.last()).toBeVisible();

  expect(failedResponses, `failed HTTP responses: ${failedResponses}`).toEqual([]);
  expect(consoleErrors, `console errors: ${consoleErrors}`).toEqual([]);
});

test("viewer presents the Lite product links without mounting a Canvas when WebGL is unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function getContextWithoutWebGL(type, ...args) {
      if (type === "webgl" || type === "webgl2") return null;
      return originalGetContext.call(this, type, ...args);
    };
  });

  await page.goto(`/showrooms/${showroomId}/enter`);

  await expect(page.getByRole("heading", { name: "Chưa thể mở chế độ xem 3D" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Thử tải lại cảnh" })).toBeVisible();
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.locator(`.v2-viewer-fallback-products a[href="/products/${chairProductId}"]`)).toBeVisible();
});

test("adaptive quality snapshots the constrained derivative URL before Canvas mounts", async ({ page }) => {
  // Two complete scene loads include a document reload on a software renderer.
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    if (!window.localStorage.getItem("showroom.display-quality.v1")) {
      window.localStorage.setItem("showroom.display-quality.v1", "CONSTRAINED");
    }
  });
  const derivativeRequests = [];
  page.on("request", (request) => {
    if (request.resourceType() === "fetch" || request.resourceType() === "other") {
      derivativeRequests.push(request.url());
    }
  });
  await page.route(`${API_BASE_URL}/api/showrooms/${showroomId}`, async (route) => {
    const response = await route.fetch();
    const showroom = await response.json();
    const modelPlacements = showroom.placements.filter((placement) => placement.asset?.kind === "MODEL");
    const distinctAssets = new Set(modelPlacements.map((placement) => placement.asset.id));
    showroom.qualityManifest = {
      schemaVersion: 1,
      activeRecipeVersion: 1,
      distinctModelAssetCount: distinctAssets.size,
      placementCount: modelPlacements.length,
      tiers: {
        HIGH: { completeAssetCount: distinctAssets.size, missingVariantCount: 0 },
        BALANCED: { completeAssetCount: distinctAssets.size, missingVariantCount: 0 },
        CONSTRAINED: { completeAssetCount: distinctAssets.size, missingVariantCount: 0 },
      },
    };
    for (const placement of modelPlacements) {
      const originalUrl = placement.modelUrl ?? placement.asset.publicUrl;
      placement.asset.qualityVariants = [
        derivativeVariant(placement.asset, originalUrl, "BALANCED"),
        derivativeVariant(placement.asset, originalUrl, "CONSTRAINED"),
      ];
    }
    await route.fulfill({ response, json: showroom });
  });

  await page.goto(`/showrooms/${showroomId}/enter`);
  // This assertion exercises the Canvas-only derivative fetch. In a headless
  // environment with no usable WebGL context, the viewer intentionally enters
  // Lite mode instead; that failure path has its own E2E coverage above.
  const qualitySelector = page.locator(".v2-quality-selector select");
  const liteFallback = page.getByRole("heading", { name: "Chưa thể mở chế độ xem 3D" });
  await expect(qualitySelector.or(liteFallback)).toBeVisible({ timeout: 30_000 });
  if (await liteFallback.isVisible()) {
    test.skip(true, "Adaptive Canvas loading requires a usable WebGL renderer");
    return;
  }
  await expect(qualitySelector).toHaveValue("CONSTRAINED");
  await expect(page.locator(".v2-viewer-loading-overlay")).toHaveAttribute("aria-hidden", "true", { timeout: 30_000 });
  expect(derivativeRequests.some((url) => url.includes("adaptive-tier=constrained"))).toBe(true);

  // Changing the tier persists the preference and reloads the whole document.
  // Register before selecting so even a fast same-URL reload cannot be missed.
  await Promise.all([
    page.waitForEvent("domcontentloaded", { timeout: 60_000 }),
    qualitySelector.selectOption("BALANCED"),
  ]);
  await expect(page.locator(".v2-quality-selector select")).toHaveValue("BALANCED", { timeout: 30_000 });
  await expect(page.locator(".v2-viewer-loading-overlay")).toHaveAttribute("aria-hidden", "true", { timeout: 30_000 });
  expect(derivativeRequests.some((url) => url.includes("adaptive-tier=balanced"))).toBe(true);
});

function derivativeVariant(asset, originalUrl, tier) {
  const url = new URL(originalUrl);
  url.searchParams.set("adaptive-tier", tier.toLowerCase());
  return {
    tier,
    assetId: `${asset.id}-${tier.toLowerCase()}`,
    key: `models/derived/e2e/${asset.id}-${tier.toLowerCase()}.glb`,
    publicUrl: url.toString(),
    sizeBytes: Math.max(1, Number(asset.sizeBytes ?? 1)),
    recipeVersion: 1,
  };
}

test("viewer remains usable across target viewports and has no WCAG A/AA violations", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const viewports = [
    { width: 1920, height: 1080 },
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 390, height: 844 },
  ];
  await page.setViewportSize(viewports[0]);
  await page.goto(`/showrooms/${interactionShowroomId}/enter`);
  await expect(page.locator(".v2-viewer-loading-overlay")).toHaveAttribute("aria-hidden", "true", { timeout: 20_000 });

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await expect(page.locator(".v2-viewer-shell")).toBeVisible();
    await expect(page.locator("canvas")).toBeVisible();
    await expect(page.locator(".v2-top-bar-actions")).toBeVisible();
    if (viewport.width === 390) await expect(page.locator(".v2-top-bar-title")).toBeHidden();
    await testInfo.attach(`showroom-viewer-${viewport.width}x${viewport.height}`, {
      body: await page.screenshot(),
      contentType: "image/png",
    });
  }

  const results = await new AxeBuilder({ page })
    .include(".v2-viewer-shell")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  expect(results.violations).toEqual([]);
});

test("product list opens an accessible deep-linked modal and Escape or Back closes it", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(`/showrooms/${showroomId}/enter`);

  const productsButton = page.getByRole("button", { name: "Sản phẩm", exact: true });
  await expect(productsButton).toBeVisible({ timeout: 15_000 });
  await productsButton.click();

  const productList = page.getByRole("dialog", { name: "Sản phẩm trong showroom" });
  await expect(productList).toBeVisible();
  await productList.getByRole("button", { name: /^Mở /i }).click();

  // The production build intentionally validates the modal's model lifecycle
  // on SwiftShader too. A cold software renderer can need longer than the
  // ordinary UI expectation while the fetched product scene is prepared.
  await expect(page.locator(".public-product-viewer--showroom-modal")).toBeVisible({ timeout: 60_000 });
  await expect.poll(async () => {
    const contentBox = await page.locator(".v2-modal-content").boundingBox();
    const controlsBox = await page.locator(".pv-left-panel").boundingBox();
    const canvasBox = await page.locator(".pv-canvas").boundingBox();
    const infoBox = await page.locator(".pv-info-panel").boundingBox();
    if (!contentBox || !controlsBox || !canvasBox || !infoBox) return false;
    return Math.abs(controlsBox.x - contentBox.x) <= 2
      && Math.abs(controlsBox.x + controlsBox.width - canvasBox.x) <= 2
      && Math.abs(canvasBox.x + canvasBox.width - infoBox.x) <= 2
      && Math.abs(infoBox.x + infoBox.width - contentBox.x - contentBox.width) <= 2
      && Math.abs(controlsBox.height - contentBox.height) <= 2;
  }).toBe(true);

  await expect.poll(async () => {
    const controlsBox = await page.locator(".pv-left-panel").boundingBox();
    const firstModeButtonBox = await page.locator(".pv-left-panel .pv-segmented button").first().boundingBox();
    const lastGroupBox = await page.locator(".pv-left-panel .pv-control-group").last().boundingBox();
    if (!controlsBox || !firstModeButtonBox || !lastGroupBox) return false;
    return firstModeButtonBox.height <= 48
      && lastGroupBox.y + lastGroupBox.height - controlsBox.y <= 320;
  }).toBe(true);

  const selectedViewMode = page.getByRole("group", { name: "Chế độ xem" }).getByRole("button", { pressed: true });
  await expect(selectedViewMode).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => selectedViewMode.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe("none");
  await expect.poll(async () => page.locator(".pv-gallery-frame img").evaluate((element) => getComputedStyle(element).objectFit)).toBe("contain");

  const devtools = await page.context().newCDPSession(page);
  await devtools.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await expect.poll(async () => page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
  await expect.poll(async () => {
    const modeTarget = await selectedViewMode.boundingBox();
    const toolbarTarget = await page.locator(".pv-toolbar button").first().boundingBox();
    return Boolean(modeTarget && toolbarTarget
      && modeTarget.height >= 44
      && toolbarTarget.width >= 44
      && toolbarTarget.height >= 44);
  }).toBe(true);

  const modalBeforeCollapse = await page.locator(".v2-modal-overlay").boundingBox();
  const canvasBeforeCollapse = await page.locator(".pv-canvas").boundingBox();
  await page.locator(".pv-left-panel__header button").click();
  await expect.poll(async () => (await page.locator(".pv-left-panel").boundingBox())?.width).toBeLessThanOrEqual(51);
  const modalAfterCollapse = await page.locator(".v2-modal-overlay").boundingBox();
  const canvasAfterCollapse = await page.locator(".pv-canvas").boundingBox();
  expect(Math.abs(modalAfterCollapse.x - modalBeforeCollapse.x)).toBeLessThan(1);
  expect(Math.abs(modalAfterCollapse.width - modalBeforeCollapse.width)).toBeLessThan(1);
  expect(canvasAfterCollapse.width).toBeGreaterThan(canvasBeforeCollapse.width);
  await expect(page).toHaveURL(/(?:\?|&)product=[^&]+(?:&|$)/);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).not.toHaveURL(/(?:\?|&)product=/);
  await expect(productsButton).toBeFocused();

  await productsButton.click();
  await page.getByRole("dialog", { name: "Sản phẩm trong showroom" })
    .getByRole("button", { name: /^Mở /i })
    .click();
  await expect(page).toHaveURL(/(?:\?|&)product=[^&]+(?:&|$)/);
  await page.goBack();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).not.toHaveURL(/(?:\?|&)product=/);
});

test("linked products activate only after a completed click gesture", async ({ page }) => {
  // CI SwiftShader can exhaust 60s across drag, re-target and modal preparation;
  // retain every real pointer gesture and the production scene lifecycle.
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(`/showrooms/${interactionShowroomId}/enter`);
  await expect(page.locator(".v2-viewer-loading-overlay")).toHaveAttribute("aria-hidden", "true", { timeout: 20_000 });

  const productsButton = page.locator(".v2-products-btn");
  await expect(productsButton).toBeVisible();
  await productsButton.click();
  const productList = page.locator(".v2-product-list-dialog");
  await expect(productList).toBeVisible();
  await expect(productList.locator("li > button")).toHaveCount(1);
  await page.keyboard.press("Escape");

  const productPoint = await hoverCanvasCandidate(page, [
    [0.5, 0.5],
    [0.5, 0.55],
    [0.5, 0.6],
  ], ".v2-target-hint");
  await page.mouse.down();
  await page.mouse.move(productPoint.x + 40, productPoint.y);
  await page.mouse.move(productPoint.x, productPoint.y);
  await page.mouse.up();
  await expect(page.locator(".v2-modal-overlay")).toBeHidden();
  await expect(page).not.toHaveURL(/(?:\?|&)product=/);

  // Dragging clears the pointer target. Leave the old hit area, then acquire
  // the hotspot again so this verifies a fresh click gesture, not stale hover.
  const canvasBox = await page.locator("canvas").boundingBox();
  expect(canvasBox).toBeTruthy();
  await page.mouse.move(canvasBox.x + 2, canvasBox.y + 2);
  await expect(page.locator(".v2-target-hint")).toBeHidden();
  const freshProductPoint = await hoverCanvasCandidate(page, [
    [0.5, 0.5],
    [0.5, 0.55],
    [0.5, 0.6],
  ], ".v2-target-hint");

  // Keep the press and release in separate event turns. R3F records the
  // product target on pointerdown before it validates the completed click.
  await page.mouse.move(freshProductPoint.x, freshProductPoint.y);
  await page.mouse.down();
  await page.waitForTimeout(50);
  await page.mouse.up();
  await expect(page.locator(".v2-modal-overlay")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".v2-modal-overlay")).toBeHidden();
});

test("waypoints ignore drag-return gestures and activate on click", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto(`/showrooms/${interactionShowroomId}/enter`);
  await expect(page.locator(".v2-viewer-loading-overlay")).toHaveAttribute("aria-hidden", "true", { timeout: 20_000 });
  const waypointPoint = await hoverCanvasCandidate(
    page,
    [[0.878, 0.718], [0.88, 0.72], [0.9, 0.7]],
    ".v2-corner-hint--waypoint",
  );
  await expect(page.locator(".v2-corner-hint--waypoint")).toContainText("Next stop");
  await page.mouse.down();
  await page.mouse.move(waypointPoint.x + 40, waypointPoint.y);
  await page.mouse.move(waypointPoint.x, waypointPoint.y);
  await page.mouse.up();
  const canvasBox = await page.locator("canvas").boundingBox();
  expect(canvasBox).toBeTruthy();
  await page.mouse.move(canvasBox.x + canvasBox.width * 0.5, canvasBox.y + canvasBox.height * 0.5);
  await page.mouse.move(waypointPoint.x, waypointPoint.y);
  await expect(page.locator(".v2-corner-hint--waypoint")).toContainText("Next stop");

  await page.mouse.click(waypointPoint.x, waypointPoint.y);
  await expect(page.locator(".v2-corner-hint--waypoint")).toBeHidden();
});

test("nonexistent showroom shows error state", async ({ page, expectConsoleError }) => {
  test.setTimeout(30_000);
  expectConsoleError("Failed to load resource: the server responded with a status of 404 (Not Found)");

  await page.goto("/showrooms/nonexistent-id-00000000/enter");

  // Both the loading and error states share the base .v2-viewer-status
  // class - only .v2-viewer-status--error is added once the fetch actually
  // fails, so wait for that specifically (matching the general class alone
  // could pass while it still reads "Loading showroom...").
  await expect(page.locator(".v2-viewer-status--error")).toBeVisible({ timeout: 10_000 });

  const text = await page.locator(".v2-viewer-status--error").textContent();
  expect(text).toMatch(/không khả dụng|không thể tải/i);
});

test("empty showroom shows empty-state hint", async ({ page }) => {
  test.setTimeout(60_000);

  const consoleErrors = ignoreKnownConsoleErrors(page);
  const failedResponses = trackFailedResponses(page);

  // Reached via its draft preview token, since it was never published (see
  // beforeAll) - this still exercises placements.length === 0 in the viewer.
  await page.goto(`/showrooms/${emptyShowroomId}/enter?preview=${emptyPreviewToken}`);

  // Wait for API response so the viewer has initialised
  await page.waitForResponse(
    (r) => r.url().includes(`/api/showrooms/${emptyShowroomId}`) && r.request().method() === "GET",
    { timeout: 15_000 },
  );

  // Empty hint should be visible when pointer is not locked and placements = 0
  await expect(page.locator(".v2-empty-hint")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator(".v2-empty-hint")).toContainText(/trống/i);

  // Back navigation is via the top bar's .v2-back-link (asserted in the
  // "published showroom loads..." test) - .v2-empty-hint itself has never
  // rendered its own link (confirmed via source), so this test no longer
  // asserts one.

  expect(failedResponses, `failed HTTP responses: ${failedResponses}`).toEqual([]);
  expect(consoleErrors, `console errors: ${consoleErrors}`).toEqual([]);
});
