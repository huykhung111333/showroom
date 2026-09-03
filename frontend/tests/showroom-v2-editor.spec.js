import { expect, test } from "./clean-browser.js";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const headers = { "x-admin-api-key": "test-admin-key" };

test("spawn point authoring saves and reloads through the current editor UI", async ({ page }) => {
  test.setTimeout(60_000);
  const showroom = await createShowroom(page, `Spawn E2E ${Date.now()}`);
  const consoleErrors = collectConsoleErrors(page);
  const failedResponses = collectFailedResponses(page);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expectWorkspace(page, "Scene");

    await selectWorkspace(page, "Visitor");
    const spawnSection = page.locator(".v2-lp-section", { hasText: "Spawn point" });
    await expect(spawnSection).toBeVisible();

    const xInput = spawnSection.getByLabel("X").first();
    const saveButton = page.getByRole("button", { name: "Save", exact: true });
    const saveResponse = waitForDraftSave(page, showroom.id);
    await xInput.fill("3");
    await xInput.press("Tab");
    // Autosave may legitimately win this race in a production build. The
    // durable assertion below is the saved snapshot, not a transient status.
    await expect(xInput).toHaveValue("3");

    const saveResponse = waitForDraftSave(page, showroom.id);
    await saveFromMore(page);
    const saved = await saveResponse;
    expect(saved.ok()).toBe(true);
    const savedBody = await saved.json();
    expect(savedBody.configSnapshot?.roomConfig?.spawnPoint?.position?.[0]).toBe(3);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    await page.reload();
    await expectWorkspace(page, "Scene");
    await selectWorkspace(page, "Visitor");
    await expect(page.locator(".v2-lp-section", { hasText: "Spawn point" }).getByLabel("X").first()).toHaveValue("3");

    expect(failedResponses.values()).toEqual([]);
    expect(consoleErrors.values()).toEqual([]);
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

test("editor asset placement flow saves a complete draft snapshot", async ({ page }) => {
  test.setTimeout(90_000);
  const showroom = await createShowroom(page, `Placement E2E ${Date.now()}`);
  const consoleErrors = collectConsoleErrors(page);
  const failedResponses = collectFailedResponses(page);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expectWorkspace(page, "Scene");

    await selectSceneSection(page, "Assets");
    const assets = page.locator(".v2-library-item");
    await expect(assets.first()).toBeVisible({ timeout: 10_000 });
    await assets.first().getByRole("button", { name: /Add/ }).click();

    await selectSceneSection(page, "Assets");
    await expect(assets.first()).toBeVisible({ timeout: 10_000 });
    await assets.first().getByRole("button", { name: /Add/ }).click();

    await selectWorkspace(page, "Scene");
    await expect(page.getByText("Placements (2)")).toBeVisible();
    await expect.poll(async () => {
      const saved = await page.request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
      if (!saved.ok()) return -1;
      const savedBody = await saved.json();
      return savedBody.draft?.configSnapshot?.placements?.length ?? 0;
    }, { timeout: 15_000 }).toBe(2);

    expect(failedResponses.values()).toEqual([]);
    expect(consoleErrors.values()).toEqual([]);
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

test("Publish joins an in-flight autosave and publishes only after its follow-up draft save", async ({ page }) => {
  test.setTimeout(90_000);
  const showroom = await createShowroom(page, `Publish save chain ${Date.now()}`);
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
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await selectSceneSection(page, "Assets");
    await page.route(`**/api/admin/showrooms/${showroom.id}/draft`, draftRoute);
    await page.locator(".v2-library-item").first().getByRole("button", { name: /Add/ }).click();
    await firstPatchStarted;

    const publish = page.getByRole("button", { name: "Publish", exact: true });
    await expect(publish).toBeEnabled();
    const publishResponse = page.waitForResponse((response) =>
      response.request().method() === "POST" && response.url().endsWith(`/api/admin/showrooms/${showroom.id}/publish`),
    );
    await publish.click();
    releaseFirstPatch();

    expect((await publishResponse).ok()).toBe(true);
    expect(patchCount).toBe(2);
  } finally {
    releaseFirstPatch?.();
    await page.unroute(`**/api/admin/showrooms/${showroom.id}/draft`, draftRoute);
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

test("Back after a draft save error keeps the draft in place until the operator confirms leave", async ({ page, expectCoreApiFailure, expectConsoleError }) => {
  test.setTimeout(60_000);
  const showroom = await createShowroom(page, `Back after save error ${Date.now()}`);
  expectCoreApiFailure({
    method: "PATCH",
    pathname: `/api/admin/showrooms/${showroom.id}/draft`,
    status: 500,
  });
  expectConsoleError("Failed to load resource: the server responded with a status of 500 (Internal Server Error)");
  const draftRoute = async (route) => {
    if (route.request().method() === "PATCH") {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "temporary draft failure" }),
      });
      return;
    }
    await route.continue();
  };

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await selectSceneSection(page, "Assets");
    await page.route(`**/api/admin/showrooms/${showroom.id}/draft`, draftRoute);
    await page.locator(".v2-library-item").first().getByRole("button", { name: /Add/ }).click();
    await expect(page.locator(".v2-save-error")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Placements (1)", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Back" }).click();
    const leaveDialog = page.getByRole("dialog", { name: "Leave without saving?" });
    await expect(leaveDialog).toBeVisible();
    await leaveDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(leaveDialog).toBeHidden();
    await expect(page.getByText("Placements (1)", { exact: true })).toBeVisible();
  } finally {
    await page.unroute(`**/api/admin/showrooms/${showroom.id}/draft`, draftRoute);
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

test("three sequential additions land in separate useful positions", async ({ page }) => {
  test.setTimeout(90_000);
  const showroom = await createShowroom(page, `Placement at view E2E ${Date.now()}`);
  const consoleErrors = collectConsoleErrors(page);
  const failedResponses = collectFailedResponses(page);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expectWorkspace(page, "Scene");

    for (let index = 0; index < 3; index += 1) {
      await selectSceneSection(page, "Assets");
      const firstAsset = page.locator(".v2-library-item").first();
      await expect(firstAsset).toBeVisible({ timeout: 10_000 });
      await firstAsset.getByRole("button", { name: /Add/ }).click();
    }

    await expect.poll(async () => {
      const saved = await page.request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
      if (!saved.ok()) return [];
      return (await saved.json()).draft?.configSnapshot?.placements?.map((placement) => placement.position) ?? [];
    }, { timeout: 15_000 }).toHaveLength(3);
    const draft = await page.request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
    const positions = (await draft.json()).draft.configSnapshot.placements.map((placement) => placement.position);
    expect(new Set(positions.map((position) => position.join(","))).size).toBe(3);

    expect(failedResponses.values()).toEqual([]);
    expect(consoleErrors.values()).toEqual([]);
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

test("keyboard commands save, undo, redo and delete a selected placement without firing from a field", async ({ page }) => {
  test.setTimeout(90_000);
  const showroom = await createShowroom(page, `Keyboard commands E2E ${Date.now()}`);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await selectSceneSection(page, "Assets");
    const add = page.locator(".v2-library-item").first().getByRole("button", { name: /Add/ });
    await add.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByText("Placements (1)", { exact: true })).toBeVisible();

    const saveResponse = waitForDraftSave(page, showroom.id);
    await page.keyboard.press("Control+S");
    expect((await saveResponse).ok()).toBe(true);

    const undoButton = page.getByRole("button", { name: "Undo" });
    await undoButton.focus();
    await expect(undoButton).toBeFocused();
    await page.keyboard.press("Control+Z");
    await expect(page.getByText("Placements (0)", { exact: true })).toBeVisible();
    // Wait for the undo render to expose the matching redo command, then use
    // the browser-independent redo chord. `Control+Y` remains covered by the
    // command resolver unit test; Chromium can reserve it during rapid focus
    // changes in headless mode.
    const redoButton = page.getByRole("button", { name: "Redo" });
    await expect(redoButton).toBeEnabled();
    await redoButton.focus();
    await page.keyboard.press("Control+Shift+Z");
    await expect(page.getByText("Placements (1)", { exact: true })).toBeVisible();
    await undoButton.focus();
    await expect(undoButton).toBeFocused();
    await page.keyboard.press("Control+D");
    await expect(page.getByText("Placements (2)", { exact: true })).toBeVisible();
    await page.keyboard.press("Control+C");
    await page.keyboard.press("Control+V");
    await expect(page.getByText("Placements (3)", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: /Transform/ }).click();
    const positionInput = page.getByRole("spinbutton", { name: "X" }).first();
    await positionInput.focus();
    await page.keyboard.press("Delete");
    await expect(page.getByText("Placements (3)", { exact: true })).toBeVisible();

    // Moving focus is enough: invoking a click can race a background save and
    // accidentally turn this keyboard-only test into a conflict-dialog test.
    await undoButton.focus();
    await expect(undoButton).toBeFocused();
    await page.keyboard.press("Delete");
    await expect(page.getByText("Placements (2)", { exact: true })).toBeVisible();
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

test("outliner supports additive and ordered range placement selection", async ({ page }) => {
  test.setTimeout(90_000);
  const showroom = await createShowroom(page, `Multi select E2E ${Date.now()}`);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    for (let index = 0; index < 3; index += 1) {
      await selectSceneSection(page, "Assets");
      await page.locator(".v2-library-item").first().getByRole("button", { name: /Add/ }).click();
    }
    await expect(page.getByText("Placements (3)", { exact: true })).toBeVisible();
    const rows = page.locator(".v2-tree-row");
    await expect(rows).toHaveCount(3);
    const selectionButtons = rows.locator(".v2-tree-select");
    await selectionButtons.nth(0).click();
    await selectionButtons.nth(2).click({ modifiers: ["Control"] });
    await expect(page.locator(".v2-tree-row.selected")).toHaveCount(2);
    await selectionButtons.nth(0).click();
    await selectionButtons.nth(2).click({ modifiers: ["Shift"] });
    await expect(page.locator(".v2-tree-row.selected")).toHaveCount(3);
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

test("creating a product from a placement stays in an accessible in-context dialog", async ({ page }) => {
  test.setTimeout(90_000);
  const showroom = await createShowroom(page, `Create product dialog E2E ${Date.now()}`);
  const assetName = "E2E product source";
  const assetResponse = await page.request.post(`${API_BASE_URL}/api/admin/assets`, {
    headers,
    data: {
      key: "models/e2e-product-source.glb",
      kind: "MODEL",
      status: "READY",
      name: assetName,
    },
  });
  // A retry reuses the same isolated E2E database, so the fixture may already
  // exist after the first attempt. It is intentionally still un-published.
  expect([201, 409]).toContain(assetResponse.status());
  const nativeDialogs = [];
  page.on("dialog", (dialog) => nativeDialogs.push(dialog.type()));

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await selectSceneSection(page, "Assets");
    const sourceAsset = page.locator(".v2-library-item", { hasText: assetName });
    await expect(sourceAsset).toBeVisible({ timeout: 10_000 });
    await sourceAsset.getByRole("button", { name: "Add" }).click();

    const createButton = page.getByRole("button", { name: "Create product from asset" });
    await expect(createButton).toBeVisible();
    await createButton.click();
    const dialog = page.getByRole("dialog", { name: "Create product from this asset" });
    await expect(dialog).toBeVisible();
    const nameInput = dialog.getByLabel("Product name");
    await expect(nameInput).toBeFocused();
    await nameInput.fill("Created without popup");
    const createResponse = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/admin/products"));
    await dialog.getByRole("button", { name: "Create product" }).click();
    const created = await (await createResponse).json();
    await expect(dialog.getByText("Created without popup is ready to edit.", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("link", { name: "Open product editor" })).toHaveAttribute("href", `${created.editorUrl}?closeOnPublish=1`);
    expect(nativeDialogs).toEqual([]);
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

test("an open editor dialog owns shortcuts so it cannot mutate the selected placement behind it", async ({ page }) => {
  test.setTimeout(90_000);
  const showroom = await createShowroom(page, `Modal shortcut isolation E2E ${Date.now()}`);
  let releaseDraftSave;
  let resolveDraftSaveFinished;
  const draftSaveFinished = new Promise((resolve) => { resolveDraftSaveFinished = resolve; });
  const draftPatchRoute = async (route) => {
    if (route.request().method() === "PATCH") {
      await new Promise((resolve) => { releaseDraftSave = resolve; });
      await route.continue();
      resolveDraftSaveFinished();
      return;
    }
    await route.continue();
  };

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await selectSceneSection(page, "Assets");
    await page.locator(".v2-library-item").first().getByRole("button", { name: /Add/ }).click();
    await expect(page.getByText("Placements (1)", { exact: true })).toBeVisible();
    // The placement may have autosaved while the scene updates. Make one
    // separate, immediate draft change so the leave dialog is deterministic;
    // the selected placement remains behind that dialog for Delete to target.
    await page.keyboard.press("Escape");
    await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
    await page.route(`**/api/admin/showrooms/${showroom.id}/draft`, draftPatchRoute);
    await page.getByLabel("Name", { exact: true }).fill(`Modal guard ${Date.now()}`);
    await expect.poll(() => typeof releaseDraftSave).toBe("function");
    await page.locator(".v2-tree-row").first().click();
    await page.getByRole("button", { name: "Back" }).click();
    const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
    await expect(dialog).toBeVisible();
    const closeButton = dialog.getByRole("button", { name: "Cancel" });
    await closeButton.focus();
    await page.keyboard.press("Delete");
    await expect(page.getByText("Placements (1)", { exact: true })).toBeVisible();

    // Escape is still handled by the modal itself; the editor's Escape command
    // must not clear selection or change the active authoring tool first.
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Placements (1)", { exact: true })).toBeVisible();
  } finally {
    if (releaseDraftSave) {
      releaseDraftSave();
      await draftSaveFinished;
    }
    await page.unroute(`**/api/admin/showrooms/${showroom.id}/draft`, draftPatchRoute);
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

test("media gallery edits live in the right inspector", async ({ page }) => {
  test.setTimeout(60_000);
  const showroom = await createShowroom(page, `Media E2E ${Date.now()}`);
  const consoleErrors = collectConsoleErrors(page);
  const failedResponses = collectFailedResponses(page);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expectWorkspace(page, "Scene");

    await selectSceneSection(page, "Media");
    await expect(page.locator(".v2-media-panel")).toBeVisible();
    await expect(page.locator(".v2-inspector").getByRole("heading", { name: "Gallery" })).toBeVisible();
    // The image library now lives in the right inspector alongside Gallery,
    // not in the left Media tab (which only keeps the Thumbnail section).
    await expect(page.locator(".v2-media-panel").locator(".v2-media-library__item")).toHaveCount(0);

    const firstLibraryItem = page.locator(".v2-inspector .v2-media-library__item").first();
    const addButton = firstLibraryItem.getByRole("button", { name: /Add to gallery/ });
    await expect(addButton).toBeVisible({ timeout: 10_000 });
    await addButton.click();

    // Each gallery entry renders as a single compact row; Title/Description/Alt
    // text are not shown inline (they live behind the row's edit button) so
    // one image never takes more than one line in the list.
    await expect(page.locator(".v2-inspector .v2-media-gallery-row")).toHaveCount(1);
    await expect(page.locator(".v2-inspector .v2-media-gallery-row").getByLabel("Title")).toHaveCount(0);

    // Adding an image selects it: the matching gallery row highlights.
    await expect(page.locator(".v2-inspector .v2-media-gallery-row.is-selected")).toHaveCount(1);

    // The library row now offers "View in gallery" instead of a dead-end
    // "Added" state — clicking it should keep the same row selected.
    await expect(firstLibraryItem.getByRole("button", { name: /View in gallery/ })).toBeVisible();
    await firstLibraryItem.getByRole("button", { name: /View in gallery/ }).click();
    await expect(page.locator(".v2-inspector .v2-media-gallery-row.is-selected")).toHaveCount(1);

    // Title/Description/Alt text are edited in a floating popup opened from
    // the row's edit button, not inline in the list.
    await page.locator(".v2-inspector .v2-media-gallery-row").getByRole("button", { name: "Edit image details" }).click();
    const editDialog = page.getByRole("dialog", { name: "Gallery image details" });
    const titleInput = editDialog.getByLabel("Title");
    await expect(titleInput).toBeVisible();
    await expect(titleInput).toBeFocused();
    await titleInput.fill("Front view");
    await editDialog.getByRole("button", { name: "Close" }).click();
    await expect(editDialog).toBeHidden();
    await expect(page.locator(".v2-inspector .v2-media-gallery-row__title")).toHaveText("Front view");

    // Clicking a gallery thumbnail opens it enlarged, centered, chrome-free.
    await page.locator(".v2-inspector .v2-media-gallery-row__thumb").first().click();
    const lightbox = page.locator(".v2-lightbox");
    await expect(lightbox).toBeVisible();
    await expect(lightbox.locator("img")).toBeVisible();
    // Click the backdrop (away from the centered image) to dismiss it.
    await lightbox.click({ position: { x: 5, y: 5 } });
    await expect(lightbox).toBeHidden();

    expect(failedResponses.values()).toEqual([]);
    expect(consoleErrors.values()).toEqual([]);
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

// Characterization coverage for X3 (MAINT-001): the local-capture/promotion
// saga (captureViewportImage/resolvePendingLocalCaptures in
// ShowroomEditorPage.jsx) has no prior E2E coverage, despite being the next
// riskiest piece slated for extraction — it touches a live WebGL canvas, a
// local blob-URL placeholder, and a real upload attempt triggered from
// inside saveDraft. This locks in current behavior first.
//
// STORAGE_PROVIDER=local (this E2E environment) has directUpload: false
// (localStorageProvider.js) — assertDirectUpload() 409s any createUpload
// call, so promotion genuinely cannot succeed here; only R2 supports it.
// That's real, current, by-design behavior (every other E2E test that
// "adds" an asset uses a pre-seeded fixture row, never a live upload), so
// this test characterizes the real local-environment path: capture,
// attempted promotion fails, the failed-upload banner and retry affordance
// appear, and — critically — the draft save is correctly blocked rather
// than silently writing an invalid local-* placeholder id.
test("capturing the viewport as a thumbnail: local storage can't promote it, so save is blocked with a retryable failure banner", async ({ page }) => {
  test.setTimeout(60_000);
  const showroom = await createShowroom(page, `Capture E2E ${Date.now()}`);
  const consoleErrors = collectConsoleErrors(page);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expectWorkspace(page, "Scene");

    await selectSceneSection(page, "Media");
    await expect(page.locator(".v2-media-panel")).toBeVisible();

    // Before capture: no thumbnail selected, preview button disabled/empty.
    const preview = page.locator(".v2-thumbnail-panel__preview");
    await expect(preview).toHaveClass(/is-empty/);
    await expect(page.getByText("No catalog image")).toBeVisible();

    await page.getByRole("button", { name: "Capture current view" }).click();

    // Capture is synchronous from the UI's perspective (canvas -> blob ->
    // local repository) — the placeholder's blob-URL preview must render
    // immediately, with no network round trip yet (nothing is uploaded
    // until save).
    await expect(preview).toHaveClass(/is-clickable/);
    await expect(preview.locator("img")).toBeVisible();
    // A pending local capture gets its own, more specific dirty-indicator
    // text (not the generic "Unsaved changes") — see
    // hasPendingLocalCaptures in ShowroomEditorPage.jsx.
    await expect(page.getByText("Capture not saved yet — click Save to upload it")).toBeVisible();

    const capabilities = page.waitForResponse(
      (response) => response.request().method() === "GET" && response.url().endsWith("/api/admin/uploads/capabilities"),
    );
    await saveFromMore(page);
    await capabilities;

    const banner = page.locator(".v2-promotion-banner");
    await expect(banner).toContainText("0/1 uploaded.");
    await expect(banner).toContainText("1 failed");
    await expect(banner.getByRole("button", { name: "Retry" })).toBeVisible();

    // The draft must never be patched with the unresolved local-* id —
    // resolvePendingLocalCaptures returning { ok: false } must block
    // saveDraft entirely, not just fail the upload and save anyway.
    const draft = await page.request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
    expect(draft.ok()).toBe(true);
    const draftBody = await draft.json();
    expect(draftBody.draft?.configSnapshot?.thumbnailAssetId ?? null).toBeNull();
    // The dirty-capture indicator must still show (nothing was silently
    // discarded) rather than falling back to a generic/misleading state.
    await expect(page.getByText("Capture not saved yet — click Save to upload it")).toBeVisible();

    // Dismissing the banner closes it without touching the pending capture.
    await banner.getByRole("button", { name: "Dismiss upload status" }).click();
    await expect(banner).toBeHidden();
    await expect(preview.locator("img")).toBeVisible();

    expect(consoleErrors.values()).toEqual([]);
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

// Characterization coverage for X3 (MAINT-001): saveDraft/reloadLatestDraft/
// keepMyChanges in ShowroomEditorPage.jsx have no prior E2E coverage despite
// being the riskiest part of a planned extraction (draft-revision-conflict
// handling). This locks in current behavior before any refactor touches it.
test("draft revision conflict: saving after another PATCH elsewhere shows the conflict dialog, and each resolution works", async ({
  page,
  request,
  expectConsoleError,
}) => {
  test.setTimeout(60_000);
  expectConsoleError("Failed to load resource: the server responded with a status of 409 (Conflict)");
  expectConsoleError("Failed to load resource: the server responded with a status of 409 (Conflict)");
  const showroom = await createShowroom(page, `Conflict E2E ${Date.now()}`);
  const consoleErrors = collectConsoleErrors(page);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expectWorkspace(page, "Scene");

    // Simulate "another tab/operator" saving first, out from under the
    // already-loaded editor session — the editor's in-memory draftVersion
    // is now stale relative to the server. Uses the `request` fixture (its
    // own cookie jar, independent of `page`'s now-logged-in session) rather
    // than `page.request`, which would carry the session cookie and trip
    // CSRF protection on this admin-authenticated PATCH.
    const elsewhere = await request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
    const elsewhereBody = await elsewhere.json();
    const elsewhereConfig = { ...elsewhereBody.draft.configSnapshot, name: "Renamed elsewhere" };
    const elsewhereSave = await request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
      headers,
      data: { config: elsewhereConfig, version: elsewhereBody.draft.version },
    });
    expect(elsewhereSave.ok()).toBe(true);

    // Now make a local edit and save — the browser still holds the
    // pre-"elsewhere" version, so the server must reject this with 409.
    await selectWorkspace(page, "Visitor");
    const spawnSection = page.locator(".v2-lp-section", { hasText: "Spawn point" });
    const xInput = spawnSection.getByLabel("X").first();
    const conflictDialog = page.getByRole("dialog", { name: "This showroom changed elsewhere" });
    await xInput.fill("7");
    await xInput.press("Tab");
    await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();
    const conflictDialog = page.getByRole("dialog", { name: "This showroom changed elsewhere" });
    // The editor's autosave is the real path that detects stale versions.
    await expect(conflictDialog).toBeVisible();
    await expect(conflictDialog.getByText(/Someone \(or another tab\) saved a newer version/)).toBeVisible();

    // "Reload latest" discards the local edit and adopts the elsewhere save.
    await conflictDialog.getByRole("button", { name: "Reload latest" }).click();
    await expect(conflictDialog).toBeHidden();
    await expect(spawnSection.getByLabel("X").first()).not.toHaveValue("7");

    // Re-create the same conflict to exercise the other resolution path.
    const second = await request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
    const secondBody = await second.json();
    const secondSave = await request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
      headers,
      data: { config: secondBody.draft.configSnapshot, version: secondBody.draft.version },
    });
    expect(secondSave.ok()).toBe(true);
    await xInput.fill("9");
    await xInput.press("Tab");
    // Don't force a specific trigger — the ambient autosave timer (1.2s) can
    // legitimately win the race against a deliberate Save click here, and
    // either path must surface the same conflict dialog.
    await expect(conflictDialog).toBeVisible({ timeout: 5_000 });

    // "Overwrite latest draft" overwrites the elsewhere save with the local edit.
    const keepResponse = page.waitForResponse(
      (response) => response.request().method() === "PATCH" && response.url().endsWith(`/api/admin/showrooms/${showroom.id}/draft`),
    );
    await conflictDialog.getByRole("button", { name: "Overwrite latest draft" }).click();
    const kept = await keepResponse;
    expect(kept.ok()).toBe(true);
    await expect(conflictDialog).toBeHidden();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    const finalState = await page.request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
    const finalBody = await finalState.json();
    expect(finalBody.draft.configSnapshot.roomConfig.spawnPoint.position[0]).toBe(9);

    // The two deliberate conflicts each log an expected "Failed to load
    // resource ... 409" browser-console entry (the fetch itself, not the
    // app) — filter those, and only those, before asserting cleanliness.
    const unexpectedErrors = consoleErrors.values().filter((text) => !/409 \(Conflict\)/.test(text));
    expect(unexpectedErrors).toEqual([]);
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

// Characterization coverage for X3: a 401 on saveDraft must show the
// session-expired dialog (handleSessionExpired) and persist the in-flight
// draft to sessionStorage so it isn't lost — also previously uncovered.
test("session expiry during save shows the session-expired dialog and persists the unsaved draft", async ({
  page,
  expectConsoleError,
}) => {
  test.setTimeout(60_000);
  expectConsoleError("Failed to load resource: the server responded with a status of 401 (Unauthorized)");
  const showroom = await createShowroom(page, `SessionExpiry E2E ${Date.now()}`);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expectWorkspace(page, "Scene");

    // Force the next draft PATCH to look like an expired session, without
    // needing to manipulate real cookies/session state.
    await page.route(`**/api/admin/showrooms/${showroom.id}/draft`, (route) => {
      route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ message: "Unauthorized" }) });
    }, { times: 1 });

    await selectWorkspace(page, "Visitor");
    const spawnSection = page.locator(".v2-lp-section", { hasText: "Spawn point" });
    const xInput = spawnSection.getByLabel("X").first();
    await xInput.fill("5");
    await xInput.press("Tab");

    const sessionDialog = page.getByRole("dialog", { name: "Session expired" });
    // The first persistence attempt may be the 1.2 s autosave rather than a
    // foreground Save click, particularly in the production build. Both paths
    // must take the same recovery branch, so wait for that outcome instead of
    // racing the disabled-while-saving topbar button.
    await expect(sessionDialog).toBeVisible();
    await expect(sessionDialog.getByText(/Your unsaved changes have been kept/)).toBeVisible();

    // The in-flight draft must be persisted before the dialog blocks
    // further editing — that's the entire point of handleSessionExpired.
    const recoveryKeys = await page.evaluate(() =>
      Object.keys(window.sessionStorage).filter((key) => key.includes("showroom")),
    );
    expect(recoveryKeys.length).toBeGreaterThan(0);
    const recovered = await page.evaluate((key) => window.sessionStorage.getItem(key), recoveryKeys[0]);
    expect(JSON.parse(recovered).roomConfig.spawnPoint.position[0]).toBe(5);

    // Dismissing without signing in again just closes the dialog — it must
    // not discard the recovery snapshot or force navigation away.
    await sessionDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(sessionDialog).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`/admin/showrooms/${showroom.id}/edit`));
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

test("ceiling lights place continuously, ignore camera drags, cancel, undo and reload", async ({ page }) => {
  test.setTimeout(90_000);
  const showroom = await createShowroom(page, `Ceiling lights E2E ${Date.now()}`);
  const consoleErrors = collectConsoleErrors(page);
  const failedResponses = collectFailedResponses(page);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expectWorkspace(page, "Scene");
    await expect(page).toHaveTitle(`Edit: ${showroom.name} | Showroom Admin`);
    await selectWorkspace(page, "Look");
    await selectLookSection(page, "Lighting");

    // Surface placement is available after the first room light exists. Seed
    // the empty-state action, then exercise continuous ceiling placement.
    await page.getByRole("button", { name: "Add panel light" }).click();
    await page.getByRole("button", { name: "Panel on ceiling" }).click();
    const toolbar = page.getByRole("region", { name: "Ceiling light placement" });
    await expect(toolbar).toBeVisible();
    await expect(toolbar.locator(".v2-light-placement-toolbar__count")).toHaveText("1/12");

    const canvas = page.locator(".v2-viewport canvas");
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    await canvas.click({ position: { x: box.width * 0.48, y: box.height * 0.58 } });
    await expect(toolbar.locator(".v2-light-placement-toolbar__count")).toHaveText("2/12");
    await canvas.click({ position: { x: box.width * 0.62, y: box.height * 0.56 } });
    await expect(toolbar.locator(".v2-light-placement-toolbar__count")).toHaveText("3/12");

    await canvas.hover({ position: { x: box.width * 0.35, y: box.height * 0.55 } });
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.45, { steps: 8 });
    await page.mouse.up();
    await expect(toolbar.locator(".v2-light-placement-toolbar__count")).toHaveText("3/12");

    await page.keyboard.press("Escape");
    await expect(toolbar).toBeHidden();
    await page.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("2/12", { exact: true })).toBeVisible();

    const saveResponse = waitForDraftSave(page, showroom.id);
    await saveFromMore(page);
    expect((await saveResponse).ok()).toBe(true);
    await page.reload();
    await expectWorkspace(page, "Scene");
    await selectWorkspace(page, "Look");
    await selectLookSection(page, "Lighting");
    await expect(page.getByText("2/12", { exact: true })).toBeVisible();

    expect(failedResponses.values()).toEqual([]);
    expect(consoleErrors.values()).toEqual([]);
  } finally {
    await deleteShowroomBestEffort(page, showroom.id);
  }
});

async function openAdmin(page, path) {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  await page.goto(path);
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-login-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

async function saveFromMore(page) {
  const topbar = page.getByRole("banner");
  await topbar.getByRole("button", { name: "More", exact: true }).click();
  await topbar.getByRole("group", { name: "More" }).getByRole("button", { name: "Save", exact: true }).click();
}

async function expectWorkspace(page, workspace) {
  await expect(page.getByRole("button", { name: `Workspace: ${workspace}`, exact: true })).toBeVisible();
}

async function selectWorkspace(page, workspace) {
  await page.getByRole("button", { name: /^Workspace:/ }).click();
  await page.getByRole("menuitem", { name: workspace, exact: true }).click();
  await expectWorkspace(page, workspace);
}

async function selectSceneSection(page, section) {
  await page.getByRole("button", { name: /^Section:/ }).click();
  await page.getByRole("menuitem", { name: section, exact: true }).click();
  await expect(page.getByRole("button", { name: `Section: ${section}`, exact: true })).toBeVisible();
}

async function selectLookSection(page, section) {
  const compactSwitcher = page.getByRole("button", { name: /^Look:/ });
  if (await compactSwitcher.isVisible()) {
    await compactSwitcher.click();
    await page.getByRole("menu", { name: "Look sections" }).getByRole("menuitem", { name: section, exact: true }).click();
    await expect(page.getByRole("button", { name: `Look: ${section}`, exact: true })).toBeVisible();
    return;
  }
  await page.getByRole("tablist", { name: "Look sections" }).getByRole("tab", { name: section, exact: true }).click();
}

async function createShowroom(page, name) {
  const created = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name },
  });
  expect(created.ok()).toBe(true);
  return created.json();
}

function waitForDraftSave(page, showroomId) {
  return page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      response.url().endsWith(`/api/admin/showrooms/${showroomId}/draft`),
    { timeout: 10_000 },
  );
}

function collectConsoleErrors(page) {
  const errors = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // The cookie-auth boot probe (GET /auth/me) 401s before login; the browser
    // logs a generic "Failed to load resource ... 401" network error. Real HTTP
    // failures are asserted precisely via collectFailedResponses instead.
    if (/Failed to load resource/i.test(text) && /401/.test(text)) return;
    errors.push(text);
  });
  return { values: () => errors };
}

function collectFailedResponses(page) {
  const failed = [];
  page.on("response", (response) => {
    // The auth boot probe (GET /auth/me) returns 401 before login — expected,
    // not a real failure.
    const isAuthProbe = response.status() === 401 && response.url().includes("/api/admin/auth/me");
    if (response.status() >= 400 && !isAuthProbe) {
      failed.push(`${response.status()} ${response.url()}`);
    }
  });
  return { values: () => failed };
}

async function deleteShowroomBestEffort(page, showroomId) {
  await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroomId}`, {
    headers,
    timeout: 5_000,
  }).catch(() => null);
}
