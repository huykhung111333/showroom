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
    await expect(page.getByRole("tab", { name: "Scene" })).toBeVisible();

    await page.getByTitle("Navigation").click();
    const spawnSection = page.locator(".v2-lp-section", { hasText: "Spawn point" });
    await expect(spawnSection).toBeVisible();

    const xInput = spawnSection.getByLabel("X").first();
    const saveButton = page.getByRole("button", { name: "Save", exact: true });
    const saveResponse = waitForDraftSave(page, showroom.id);
    await xInput.fill("3");
    await xInput.press("Tab");
    // Autosave may persist the edit before the test reaches the explicit
    // button. The durable save response is the contract; the transient dirty
    // label is not.
    await expect.poll(async () => (
      await page.getByText("Saved", { exact: true }).isVisible() || await saveButton.isEnabled()
    ), { timeout: 5_000 }).toBe(true);
    if (!await page.getByText("Saved", { exact: true }).isVisible()) {
      await saveButton.click();
    }
    const saved = await saveResponse;
    expect(saved.ok()).toBe(true);
    const savedBody = await saved.json();
    expect(savedBody.configSnapshot?.roomConfig?.spawnPoint?.position?.[0]).toBe(3);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("tab", { name: "Scene" })).toBeVisible();
    await page.getByTitle("Navigation").click();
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
    await expect(page.getByRole("tab", { name: "Scene" })).toBeVisible();

    await page.getByRole("tab", { name: "Assets", exact: true }).click();
    const assets = page.locator(".v2-library-item");
    await expect(assets.first()).toBeVisible({ timeout: 10_000 });
    await assets.first().getByRole("button", { name: /Add/ }).click();

    await page.getByRole("tab", { name: "Assets", exact: true }).click();
    await expect(assets.first()).toBeVisible({ timeout: 10_000 });
    await assets.first().getByRole("button", { name: /Add/ }).click();

    await page.getByRole("tab", { name: "Scene" }).click();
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

test("media gallery edits live in the right inspector", async ({ page }) => {
  test.setTimeout(60_000);
  const showroom = await createShowroom(page, `Media E2E ${Date.now()}`);
  const consoleErrors = collectConsoleErrors(page);
  const failedResponses = collectFailedResponses(page);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expect(page.getByRole("tab", { name: "Scene" })).toBeVisible();

    await page.getByTitle("Media").click();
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
    await expect(page.getByRole("tab", { name: "Scene" })).toBeVisible();

    await page.getByTitle("Media").click();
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
    await page.getByRole("button", { name: "Save", exact: true }).click();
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
    await expect(page.getByRole("tab", { name: "Scene" })).toBeVisible();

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
    await page.getByTitle("Navigation").click();
    const spawnSection = page.locator(".v2-lp-section", { hasText: "Spawn point" });
    const xInput = spawnSection.getByLabel("X").first();
    const conflictDialog = page.getByRole("dialog", { name: "This showroom changed elsewhere" });
    await xInput.fill("7");
    await xInput.press("Tab");
    // The edit is observable either as the brief dirty state or, when the
    // 1.2s autosave wins on a loaded software renderer, as the resulting
    // conflict dialog. Both prove the stale revision was submitted; treating
    // the intermediate label as mandatory made this test timing-dependent.
    await expect.poll(async () => {
      const [dirty, conflicted] = await Promise.all([
        page.getByText("Unsaved changes", { exact: true }).isVisible(),
        conflictDialog.isVisible(),
      ]);
      return dirty || conflicted;
    }, { timeout: 5_000 }).toBe(true);
    if (!await conflictDialog.isVisible()) {
      await page.getByRole("button", { name: "Save", exact: true }).click();
    }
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

    // "Keep my changes" overwrites the elsewhere save with the local edit.
    const keepResponse = page.waitForResponse(
      (response) => response.request().method() === "PATCH" && response.url().endsWith(`/api/admin/showrooms/${showroom.id}/draft`),
    );
    await conflictDialog.getByRole("button", { name: "Keep my changes" }).click();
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
    await expect(page.getByRole("tab", { name: "Scene" })).toBeVisible();

    // Force the next draft PATCH to look like an expired session, without
    // needing to manipulate real cookies/session state.
    await page.route(`**/api/admin/showrooms/${showroom.id}/draft`, (route) => {
      route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ message: "Unauthorized" }) });
    }, { times: 1 });

    await page.getByTitle("Navigation").click();
    const spawnSection = page.locator(".v2-lp-section", { hasText: "Spawn point" });
    const xInput = spawnSection.getByLabel("X").first();
    await xInput.fill("5");
    await xInput.press("Tab");

    const sessionDialog = page.getByRole("dialog", { name: "Session expired" });
    const saveButton = page.getByRole("button", { name: "Save", exact: true });
    // Autosave is itself a saveDraft invocation. On a busy renderer it can
    // dispatch before this test reaches the manual button, which correctly
    // disables the button until the intercepted 401 opens the dialog.
    await expect.poll(async () => (
      await sessionDialog.isVisible() || await saveButton.isEnabled()
    ), { timeout: 5_000 }).toBe(true);
    if (!await sessionDialog.isVisible()) {
      await saveButton.click();
    }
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
    await expect(page.getByRole("tab", { name: "Scene" })).toBeVisible();
    await expect(page).toHaveTitle(`Edit: ${showroom.name} | Showroom Admin`);
    await page.getByRole("tab", { name: "Lights" }).click();

    await page.getByRole("button", { name: "Panel on ceiling" }).click();
    const toolbar = page.getByRole("region", { name: "Ceiling light placement" });
    await expect(toolbar).toBeVisible();
    await expect(toolbar.locator(".v2-light-placement-toolbar__count")).toHaveText("0/12");

    const canvas = page.locator(".v2-viewport canvas");
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    await canvas.click({ position: { x: box.width * 0.48, y: box.height * 0.58 } });
    await expect(toolbar.locator(".v2-light-placement-toolbar__count")).toHaveText("1/12");
    await canvas.click({ position: { x: box.width * 0.62, y: box.height * 0.56 } });
    await expect(toolbar.locator(".v2-light-placement-toolbar__count")).toHaveText("2/12");

    await canvas.hover({ position: { x: box.width * 0.35, y: box.height * 0.55 } });
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.45, { steps: 8 });
    await page.mouse.up();
    await expect(toolbar.locator(".v2-light-placement-toolbar__count")).toHaveText("2/12");

    await page.keyboard.press("Escape");
    await expect(toolbar).toBeHidden();
    await page.getByRole("toolbar", { name: "Canvas tools" }).getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("1/12", { exact: true })).toBeVisible();

    const saveResponse = waitForDraftSave(page, showroom.id);
    await page.getByRole("banner").getByRole("button", { name: "Save", exact: true }).click();
    expect((await saveResponse).ok()).toBe(true);
    await page.reload();
    await expect(page.getByRole("tab", { name: "Scene" })).toBeVisible();
    await page.getByRole("tab", { name: "Lights" }).click();
    await expect(page.getByText("1/12", { exact: true })).toBeVisible();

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
