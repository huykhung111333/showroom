import { Buffer } from "node:buffer";
import { expect, test } from "@playwright/test";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const headers = { "x-admin-api-key": "test-admin-key" };

test("Phase 4 spawn point, room settings, and preview flow", async ({ page }) => {
  test.setTimeout(120_000);
  const created = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name: `Phase 4 E2E ${Date.now()}` },
  });
  expect(created.ok()).toBe(true);
  const showroom = await created.json();

  const consoleErrors = [];
  const failedResponses = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400 && !response.url().includes("/api/admin/room-templates"))
      failedResponses.push(`${response.status()} ${response.url()}`);
  });

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expect(page.getByRole("button", { name: "Scene" })).toBeVisible();

    // ── Spawn authoring ──────────────────────────────────────────────────────
    await page.getByRole("button", { name: "Scene" }).click();
    const spawnRow = page.locator(".v2-tree-row", { hasText: "Spawn Point" });
    await expect(spawnRow).toBeVisible();
    await spawnRow.click();

    await expect(page.locator(".v2-inspector-title")).toContainText("Spawn Point");

    const xInput = page.locator(".v2-inspector-section").getByLabel("X").first();
    await xInput.fill("3");
    await xInput.press("Tab");
    await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();

    // Click statusbar to transfer focus away from inputs before undo/redo
    await page.locator(".v2-statusbar").click();
    await page.keyboard.press("Control+z");
    await expect(xInput).toHaveValue("0.000");
    await page.keyboard.press("Control+Shift+z");
    await expect(xInput).toHaveValue("3.000");

    const saveButton = page.getByRole("button", { name: "Save", exact: true });
    await expect(saveButton).toBeEnabled();
    const [, snapshotResponse] = await Promise.all([
      saveButton.click(),
      page.waitForResponse(
        (response) => response.url().endsWith(`/api/admin/showrooms/${showroom.id}/snapshot`),
        { timeout: 10_000 },
      ),
    ]);
    expect(snapshotResponse.ok()).toBe(true);
    const snapshotBody = await snapshotResponse.json();
    expect(snapshotBody.roomConfig?.spawnPoint?.position?.[0]).toBe(3);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    // ── Preview mode: enter and exit, editor camera state preserved ──────────
    await page.getByRole("button", { name: "Preview as visitor" }).click();
    await expect(page.locator(".v2-preview-banner")).toBeVisible();
    await expect(page.getByRole("button", { name: "Back to Edit" })).toBeVisible();

    await page.getByRole("button", { name: "Back to Edit" }).click();
    // Editor toolbar reappears
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
    // Preview did not dirty the snapshot
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    // ── Spawn persistence (reload) ────────────────────────────────────────────
    await page.reload();
    await expect(page.getByRole("button", { name: "Scene" })).toBeVisible();
    await page.getByRole("button", { name: "Scene" }).click();
    await page.locator(".v2-tree-row", { hasText: "Spawn Point" }).click();
    await expect(page.locator(".v2-inspector-title")).toContainText("Spawn Point");
    await expect(page.locator(".v2-inspector-section").getByLabel("X").first()).toHaveValue("3.000");

    // ── Room settings: change fog distance, save, verify persistence ──────────
    // Deselect spawn to reveal Showroom Inspector (Scene button moves focus off input)
    await page.getByRole("button", { name: "Scene" }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".v2-inspector-title")).toContainText("Showroom Inspector");

    const fogGroup = page.locator(".v2-prop-group", { hasText: "Fog distance" });
    await fogGroup.locator("input").fill("100");
    await fogGroup.locator("input").press("Tab");

    const walkSpeedGroup = page.locator(".v2-prop-group", { hasText: "Walk speed" });
    const walkSpeedInput = walkSpeedGroup.locator('input[type="number"]');
    await walkSpeedInput.fill("2.5");
    await walkSpeedInput.press("Tab");
    await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();

    const saveButton2 = page.getByRole("button", { name: "Save", exact: true });
    const [, fogSnapshotResponse] = await Promise.all([
      saveButton2.click(),
      page.waitForResponse(
        (response) => response.url().endsWith(`/api/admin/showrooms/${showroom.id}/snapshot`),
        { timeout: 10_000 },
      ),
    ]);
    expect(fogSnapshotResponse.ok()).toBe(true);
    const fogBody = await fogSnapshotResponse.json();
    expect(fogBody.roomConfig?.fogDistance).toBe(100);
    expect(fogBody.roomConfig?.walkSpeed).toBe(2.5);
    // Spawn survives room setting update
    expect(fogBody.roomConfig?.spawnPoint?.position?.[0]).toBe(3);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    // Reload and verify fog distance persisted
    await page.reload();
    await expect(page.getByRole("button", { name: "Scene" })).toBeVisible();
    // Nothing selected → Showroom Inspector with Room settings visible
    await expect(page.locator(".v2-prop-group", { hasText: "Fog distance" }).locator("input")).toHaveValue("100.0");
    await expect(page.locator(".v2-prop-group", { hasText: "Walk speed" }).locator('input[type="number"]')).toHaveValue("2.500");

    expect(failedResponses).toEqual([]);
    expect(consoleErrors).toEqual([]);
  } finally {
    await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, {
      headers,
      timeout: 5_000,
    });
  }
});

test("Room Template admin CRUD smoke flow", async ({ page }) => {
  test.setTimeout(60_000);
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await openAdmin(page, "/admin/room-templates");
  await expect(page.getByRole("heading", { name: "Room Templates", level: 1 })).toBeVisible();

  // Built-in templates section header visible
  await expect(page.getByRole("heading", { name: "Built-in templates" })).toBeVisible();

  // Create a custom template (name only, no asset required)
  await page.getByRole("button", { name: "New Template" }).click();
  await page.getByPlaceholder("e.g. Modern Gallery").fill("E2E Test Template");
  await page.getByRole("button", { name: "Create template" }).click();
  await expect(page.getByText(/E2E Test Template" created/)).toBeVisible();

  // Template appears in the custom section; usage count shows 0
  const templateRow = page.locator("tr", { hasText: "E2E Test Template" });
  await expect(templateRow).toBeVisible();
  await expect(templateRow.locator("td").nth(3)).toHaveText("0");

  // Edit the template name
  await templateRow.getByRole("button", { name: "Edit" }).click();
  const nameInput = page.getByPlaceholder("e.g. Modern Gallery");
  await nameInput.fill("E2E Test Template Renamed");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/E2E Test Template Renamed" updated/)).toBeVisible();

  // Delete the template
  const renamedRow = page.locator("tr", { hasText: "E2E Test Template Renamed" });
  await renamedRow.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText(/E2E Test Template Renamed" deleted/)).toBeVisible();
  await expect(page.locator("tr", { hasText: "E2E Test Template Renamed" })).not.toBeVisible();

  expect(consoleErrors).toEqual([]);
});

async function openAdmin(page, path) {
  // This suite asserts on hardcoded English text throughout; pin the app to
  // English so it doesn't break now that vi is the i18n default. Dedicated
  // vi-default + language-switch coverage lives in public-routes.smoke.spec.js
  // and showroom-v2-viewer.spec.js instead of rewriting every assertion here.
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  await page.goto(path);
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-key-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

test("Phase 3 editor authoring flow saves a complete snapshot", async ({ page }) => {
  test.setTimeout(180_000);
  const created = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name: `Phase 3 E2E ${Date.now()}` },
  });
  expect(created.ok()).toBe(true);
  const showroom = await created.json();
  const consoleErrors = [];
  const failedResponses = [];

  // Return a minimal valid GLB binary for model requests so GLTFLoader succeeds
  // instantly (without geometry) instead of retrying after a network error.
  // Without this, Vite's SPA fallback serves index.html which Three.js parses as
  // binary, fails on the magic-number check, and may retry repeatedly.
  await page.route(/\.(glb|gltf)(\?.*)?$/, async (route) => {
    const json = '{"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[]}]}';
    const pad = (4 - (json.length % 4)) % 4;
    const jsonBuf = Buffer.from(json + ' '.repeat(pad), 'utf8');
    const total = 12 + 8 + jsonBuf.length;
    const buf = Buffer.alloc(total);
    buf.write('glTF', 0, 'ascii');       // magic
    buf.writeUInt32LE(2, 4);             // version
    buf.writeUInt32LE(total, 8);         // total length
    buf.writeUInt32LE(jsonBuf.length, 12); // JSON chunk length
    buf.writeUInt32LE(0x4E4F534A, 16);   // JSON chunk type
    jsonBuf.copy(buf, 20);
    await route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: buf });
  });

  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
  });

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expect(page.getByRole("button", { name: "Scene" })).toBeVisible();

    await page.getByRole("button", { name: "Products" }).click();
    const chair = page.locator(".v2-library-item", { hasText: "Modern Chair" });
    const table = page.locator(".v2-library-item", { hasText: "Display Table" });
    await chair.getByRole("button", { name: /Add/ }).click();
    await table.getByRole("button", { name: /Add/ }).click();

    await page.getByRole("button", { name: "Scene" }).click();
    await expect(page.getByText("Products (2)")).toBeVisible();
    await page.locator(".v2-tree-select", { hasText: "Modern Chair" }).click();
    await page.getByRole("button", { name: "Frame selected (F)" }).click();
    await page.getByRole("button", { name: "Frame all (Home)" }).click();

    const transform = page.locator(".v2-inspector-section", { hasText: "Transform" });
    const positionX = transform.getByLabel("X").first();
    await positionX.fill("2");
    await positionX.press("Tab");
    await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();

    await page.locator(".v2-statusbar").click();
    await page.keyboard.press("Control+z");
    await expect(positionX).toHaveValue("0.000");
    await page.keyboard.press("Control+Shift+z");
    await expect(positionX).toHaveValue("2.000");

    // Danger zone starts collapsed (initialOpen={false}). Expand it first so
    // Duplicate and Remove buttons render in the DOM.
    await page.getByRole("button", { name: "Danger zone" }).click();

    await page.getByRole("button", { name: "Duplicate", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Duplicate" }).click();
    await expect(page.getByText("Products (3)")).toBeVisible();
    await expect(page.locator(".v2-inspector-title")).toHaveText("Modern Chair (2)");

    // After duplicate, the same PropertyPanel instance is reused for Modern Chair (2),
    // so Danger zone remains expanded and Remove is immediately accessible.
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await expect(page.getByText("Products (2)")).toBeVisible();

    const saveButton = page.getByRole("button", { name: "Save", exact: true });
    await expect(saveButton).toBeEnabled();
    const [, snapshotResponse] = await Promise.all([
      saveButton.click(),
      page.waitForResponse((response) =>
        response.url().endsWith(`/api/admin/showrooms/${showroom.id}/snapshot`),
      { timeout: 10_000 }),
    ]);
    expect(snapshotResponse.ok()).toBe(true);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    // Verify persistence via API (avoids a second full WebGL scene load in headless Chromium)
    const saved = await page.request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
    expect(saved.ok()).toBe(true);
    const savedBody = await saved.json();
    expect(savedBody.products?.length ?? 0).toBe(2);

    expect(failedResponses).toEqual([]);
    expect(consoleErrors).toEqual([]);
  } finally {
    await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, {
      headers,
      timeout: 5_000,
    });
  }
});

test("Phase 5: working copy banner, discard draft, and publish validation", async ({ page }) => {
  test.setTimeout(120_000);

  // Create a showroom to publish
  const created = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name: `Phase 5 E2E ${Date.now()}` },
  });
  expect(created.ok()).toBe(true);
  const showroom = await created.json();

  // Showrooms cannot be published with zero placements (MISSING_PLACEMENTS
  // in showroomService.js, an intentional rule) - add one before publishing.
  const chairProduct = await page.request.get(`${API_BASE_URL}/api/products/chair`);
  expect(chairProduct.ok()).toBe(true);
  const { modelAsset } = await chairProduct.json();
  const draftPatch = await page.request.patch(
    `${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`,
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
            },
          ],
        },
        version: showroom.draft.version,
      },
    },
  );
  expect(draftPatch.ok()).toBe(true);

  const consoleErrors = [];
  const failedResponses = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("response", (response) => {
    if (
      response.status() >= 400 &&
      !response.url().includes("/api/admin/room-templates") &&
      !response.url().includes("/validate-publish")
    ) {
      failedResponses.push(`${response.status()} ${response.url()}`);
    }
  });

  try {
    // Publish the showroom via API so the editor opens it in working-copy mode.
    // Matches publishShowroomEditor's real method in adminApi.js - the route
    // is router.post(...), not patch.
    const publishResponse = await page.request.post(
      `${API_BASE_URL}/api/admin/showrooms/${showroom.id}/publish`,
      { headers },
    );
    expect(publishResponse.ok()).toBe(true);

    // ── Open the published showroom → editor auto-creates a draft ────────────
    // Register the waitForResponse BEFORE opening the page so we don't miss the
    // draft creation POST that fires as soon as the editor mounts.
    const draftCreated = page.waitForResponse(
      (response) =>
        response.url().includes(`/api/admin/showrooms/${showroom.id}/draft`) &&
        response.request().method() === "POST",
      { timeout: 20_000 },
    );
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await draftCreated;

    // Draft banner should appear
    await expect(page.locator(".v2-draft-banner")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(".v2-draft-banner")).toContainText("Editing working copy");

    // ── Discard draft → live version restored ────────────────────────────────
    const discardBtn = page.locator(".v2-draft-actions").getByRole("button", { name: "Discard" });
    await expect(discardBtn).toBeVisible();

    await discardBtn.click();
    await page.getByRole("dialog").getByRole("button", { name: "Discard" }).click();

    // Banner disappears after discard
    await expect(page.locator(".v2-draft-banner")).not.toBeVisible({ timeout: 8_000 });
    const restored = await page.request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
    expect(restored.ok()).toBe(true);
    const restoredShowroom = await restored.json();
    expect(restoredShowroom.draft).toBeNull();
    expect(restoredShowroom.name).toBe(showroom.name);

    expect(failedResponses).toEqual([]);
    expect(consoleErrors).toEqual([]);
  } finally {
    // This showroom was published above - only DRAFT/ARCHIVED showrooms can
    // be deleted, so archive it first.
    await page.request.post(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/status`, {
      headers,
      data: { status: "ARCHIVED" },
    });
    await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, {
      headers,
      timeout: 5_000,
    });
  }
});
