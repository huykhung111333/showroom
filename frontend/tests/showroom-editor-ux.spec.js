import { expect, test } from "./clean-browser.js";
import AxeBuilder from "@axe-core/playwright";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const headers = { "x-admin-api-key": "test-admin-key" };

test("showroom editor empty state routes to the asset library", async ({ page }) => {
  const showroom = await createShowroom(page, `UX Empty ${Date.now()}`);
  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expect(page.getByText("Start building your showroom")).toBeVisible();
    await expect(page.getByLabel("FPS")).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Browse assets" }).click();
    await expect(page.getByRole("region", { name: "Upload a local file" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Open Asset Upload" })).toHaveAttribute("target", "_blank");
    await expect(page.getByRole("button", { name: /Drop a 3D model or image here/ })).toHaveAttribute("aria-disabled", "true");
    const assetPicker = page.getByRole("dialog", { name: "Assets" });
    await expect(assetPicker).toHaveCSS("background-color", "rgb(17, 24, 39)");
    await expect(assetPicker.locator(".v2-asset-picker-content")).toHaveCSS("overflow-x", "hidden");
    const assetFilter = assetPicker.getByRole("combobox", { name: "Filter assets" });
    await expect(assetFilter).toHaveCSS("width", "92px");
    await expect(assetFilter).toHaveCSS("background-color", "rgb(13, 17, 23)");
    const assetSearch = assetPicker.getByRole("searchbox", { name: "Search assets" });
    expect(await assetSearch.evaluate((input) => (
      input.getBoundingClientRect().top - input.parentElement.getBoundingClientRect().top
    ))).toBeLessThan(20);
    await assetPicker.getByRole("button", { name: "Close" }).click();
    await expect(assetPicker).toBeHidden();
    await expect(page.getByRole("combobox", { name: /^HDR preset/ })).toBeHidden();
    await selectWorkspace(page, "Look");
    await selectLookSection(page, "Environment");
    await expect(page.getByRole("combobox", { name: /^HDR preset/ })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /^Show HDR image/ })).toBeDisabled();
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("showroom editor groups frequent work into labelled Scene, Look, and Visitor contexts", async ({ page }) => {
  // This traverses every editor workspace while a full R3 scene runs under
  // CI SwiftShader, so cleanup needs headroom beyond the global 120s budget.
  test.setTimeout(180_000);
  const showroom = await createShowroom(page, `UX workspace contexts ${Date.now()}`);
  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expandWorkspaceTabs(page);

    await expect(page.getByRole("tab", { name: "Scene", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Look", exact: true })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Visitor", exact: true })).toBeVisible();
    await expect(page.locator(".v2-panel-tabs--workspace svg")).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Scene actions" })).toBeAttached();
    await expect(page.getByRole("button", { name: "Objects", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Scene", exact: true })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: "Assets", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Show room structure" })).toBeVisible();
    const readinessBeforeAdvanced = await page.locator("#showroom-publish-readiness").evaluate((element) => element.getBoundingClientRect().top);
    const advancedSettingsToggleTop = await page.getByRole("button", { name: "Show room structure" }).evaluate((element) => element.getBoundingClientRect().top);
    expect(readinessBeforeAdvanced).toBeLessThan(advancedSettingsToggleTop);
    await expect(page.locator('select[name="space-type"]')).toBeHidden();
    await page.getByRole("button", { name: "Show room structure" }).click();
    await expect(page.locator('select[name="space-type"]')).toBeVisible();

    await page.getByRole("tab", { name: "Look", exact: true }).click();
    const lookSections = page.getByRole("tablist", { name: "Look sections" });
    const roomStyleTab = lookSections.getByRole("tab", { name: "Room style", exact: true });
    await expect(roomStyleTab).toHaveAttribute("aria-selected", "true");
    await expect(lookSections.getByRole("tab", { name: "Environment", exact: true })).toBeVisible();
    await expect(lookSections.getByRole("tab", { name: "Lighting", exact: true })).toBeVisible();
    await expect(lookSections.getByRole("tab", { name: "Post-processing", exact: true })).toBeVisible();
    const roomLooks = page.locator(".v2-lighting-look-presets");
    await expect(roomLooks.getByText("Room style", { exact: true })).toBeVisible();
    await expect(roomLooks.getByRole("button", { name: "Studio" })).toBeVisible();
    await roomLooks.getByRole("button", { name: "Gallery" }).click();
    await expect(roomLooks.getByRole("button", { name: "Gallery" })).toHaveAttribute("aria-pressed", "true");
    await roomStyleTab.press("ArrowRight");
    await expect(lookSections.getByRole("tab", { name: "Environment", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("combobox", { name: /^HDR preset/ })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /^Show exterior through openings/ })).toBeVisible();
    await expect(roomLooks).toBeHidden();
    await lookSections.getByRole("tab", { name: "Lighting", exact: true }).click();
    await expect(page.getByText("Lighting essentials", { exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Time of day" }).getByRole("button", { name: "Morning" })).toBeVisible();
    await expect(page.locator(".v2-lighting-sun-direction")).toBeHidden();
    await page.locator(".v2-lighting-disclosure", { hasText: "Sun direction" }).first().locator("summary").click();
    await expect(page.locator(".v2-lighting-sun-direction")).toBeVisible();
    await expect(page.getByText("Room lights", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add panel light" })).toBeVisible();
    await lookSections.getByRole("tab", { name: "Post-processing", exact: true }).click();
    await expect(page.locator('.v2-lighting-section[data-look-section="post_processing"]')).toBeVisible();
    await expect(page.getByText("Lighting essentials", { exact: true })).toBeHidden();

    await page.getByRole("tab", { name: "Visitor", exact: true }).click();
    await expect(page.getByRole("button", { name: "Free roam" })).toBeVisible();
    await expect(page.getByText("Visitor area", { exact: true })).toBeVisible();
    await expect(page.getByRole("spinbutton", { name: /^Visitor radius/ })).toBeVisible();
    await page.getByRole("button", { name: "Guided waypoints" }).click();
    await expect(page.getByText("Marker display", { exact: true })).toBeVisible();
    await expect(page.locator(".v2-navigation-display-settings")).toBeHidden();
    await page.getByRole("button", { name: /Marker display/ }).click();
    await expect(page.locator(".v2-navigation-display-settings")).toBeVisible();

    await page.getByRole("tab", { name: "Scene", exact: true }).click();
    await expect(page.getByRole("button", { name: "Assets", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Assets", exact: true }).click();
    await page.locator(".v2-library-item").first().getByRole("button", { name: /Add/ }).click();
    const selectedRow = page.locator(".v2-tree-row").first();
    const selectedLabel = (await selectedRow.locator(".v2-tree-label").textContent()).trim();
    await selectedRow.locator(".v2-tree-select").click();
    await expect(page.getByRole("heading", { name: selectedLabel })).toBeVisible();

    await page.getByRole("tab", { name: "Visitor", exact: true }).click();
    await expect(page.getByRole("heading", { name: selectedLabel })).toBeVisible();
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("showroom editor changes navigation form when the sidebar becomes narrow", async ({ page }) => {
  const showroom = await createShowroom(page, `UX narrow workspace ${Date.now()}`);
  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    const resizeHandle = page.locator(".v2-panel-resize-handle--left");
    await resizeHandle.focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(page.locator(".v2-sidebar")).toHaveCSS("width", "220px");

    await expect(page.locator(".v2-panel-tabs--workspace")).toBeHidden();
    await expect(page.getByRole("button", { name: "Workspace: Scene" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Workspace: Scene" })).toContainText("Workspace");
    await expect(page.getByRole("button", { name: "Section: Objects" })).toContainText("Section");
    const compactWorkspaceLayout = await page.getByRole("button", { name: "Workspace: Scene" }).evaluate((trigger) => {
      const toggle = document.querySelector(".v2-sidebar .v2-panel-toggle");
      const triggerRect = trigger.getBoundingClientRect();
      const toggleRect = toggle.getBoundingClientRect();
      return { triggerRight: triggerRect.right, toggleLeft: toggleRect.left };
    });
    expect(compactWorkspaceLayout.triggerRight).toBeLessThanOrEqual(compactWorkspaceLayout.toggleLeft);
    await page.getByRole("button", { name: "Workspace: Scene" }).click();
    const workspaceMenu = page.getByRole("menu", { name: "Showroom authoring workspaces" });
    const currentWorkspace = workspaceMenu.getByRole("menuitem", { name: "Scene" });
    await expect(currentWorkspace).toHaveAttribute("aria-current", "true");
    await expect(currentWorkspace.locator("svg")).toBeVisible();
    await workspaceMenu.getByRole("menuitem", { name: "Look" }).click();
    await expect(page.getByRole("button", { name: "Look: Room style" })).toBeVisible();
    await page.getByRole("button", { name: "Look: Room style" }).click();
    await page.getByRole("menu", { name: "Look sections" }).getByRole("menuitem", { name: "Lighting" }).click();
    await expect(page.getByText("Lighting essentials", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Workspace: Look" }).click();
    await page.getByRole("menu", { name: "Showroom authoring workspaces" }).getByRole("menuitem", { name: "Scene" }).click();
    await expect(page.getByRole("button", { name: "Section: Objects" })).toBeVisible();
    await page.getByRole("button", { name: "Section: Objects" }).click();
    await page.getByRole("menu", { name: "Scene actions" }).getByRole("menuitem", { name: "Assets" }).click();
    await expect(page.getByRole("region", { name: "Upload a local file" })).toBeVisible();
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("showroom editor uses a semantic minimum-viewport gate", async ({ page }) => {
  await page.setViewportSize({ width: 1279, height: 720 });
  await page.goto("/admin/showrooms/not-mounted/edit");
  await expect(page.getByRole("status")).toContainText("1280 × 720");
  await expect(page.locator(".v2-editor-shell")).toHaveCount(0);
  await expect(page.locator("canvas")).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 719 });
  await expect(page.getByRole("status")).toContainText("1280 × 720");
  await expect(page.locator("canvas")).toHaveCount(0);
});

test("publish readiness stays revision-aware, exposes every issue, and takes the operator to the affected placement", async ({ page }) => {
  const showroom = await createShowroom(page, `UX Readiness ${Date.now()}`);
  const placements = Array.from({ length: 6 }, (_, index) => ({
    id: `invalid-placement-${index}`,
    localId: `invalid-placement-${index}`,
    assetId: null,
    linkedProductId: null,
    instanceLabel: `Invalid placement ${index + 1}`,
    position: [index, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    isInteractive: false,
    editorLocked: false,
  }));
  const saved = await page.request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
    headers,
    data: {
      version: showroom.draft.version,
      config: { ...showroom.draft.configSnapshot, placements },
    },
  });
  expect(saved.ok()).toBe(true);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    const statusButton = page.getByRole("button", { name: "Status", exact: true });
    await statusButton.click();
    const statusPopover = page.getByRole("dialog", { name: "Status" });
    await statusPopover.getByRole("button", { name: /Publish/ }).click();
    const readiness = page.locator("#showroom-publish-readiness");
    await expect(readiness).toBeVisible();

    // The former summary silently discarded all but four issues. A complete
    // queue must let an operator reach every affected entity in one pass.
    const issueButtons = readiness.locator(".v2-publish-issue-list button");
    // Each intentionally incomplete placement has two blocking checks. The
    // point is that all twelve, rather than the old first four, are available.
    await expect(issueButtons).toHaveCount(12);
    await issueButtons.first().click();
    await expect(page.getByRole("heading", { name: "Invalid placement 1" })).toBeVisible();

    // Any local edit makes the old server validation explicitly stale instead
    // of continuing to show results from the previous draft revision.
    await statusButton.click();
    await statusPopover.getByRole("button", { name: /Publish/ }).click();
    await page.getByLabel("Name").fill("Changed after readiness check");
    await expect(readiness.locator(".v2-publish-summary--stale span")).toHaveText("Changes need checking");
    await expect(readiness.getByText("Save and recheck this draft before publishing.", { exact: true })).toBeVisible();
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("asset library searches server-side past the first 100 authorized assets", async ({ page }) => {
  test.setTimeout(120_000);
  const showroom = await createShowroom(page, `UX Asset paging ${Date.now()}`);
  const prefix = "e2e-editor-paging";
  try {
    // These records intentionally have safe relative keys and are never added
    // to a scene; they are solely an isolated catalogue fixture for paging.
    for (let index = 0; index < 101; index += 1) {
      const response = await page.request.post(`${API_BASE_URL}/api/admin/assets`, {
        headers,
        data: {
          key: `models/${prefix}-${String(index).padStart(3, "0")}.glb`,
          kind: "MODEL",
          status: "READY",
          name: `Paging model ${index + 1}`,
        },
      });
      // Asset deletion is intentionally disabled outside the approved cleanup
      // workflow, so these reusable E2E fixture records are backed by files
      // created in setupE2EDatabase.js and persist only for this disposable DB.
      expect([201, 409]).toContain(response.status());
    }

    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expandWorkspaceTabs(page);
    await page.getByRole("button", { name: "Assets", exact: true }).click();
    const search = page.getByRole("searchbox", { name: "Search assets" });
    await search.fill(prefix);

    const assetRows = page.locator(".v2-library-item");
    await expect(assetRows).toHaveCount(50);
    await expect(page.getByText("Showing 50 of 101 matching assets", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Load more models" }).click();
    await expect(assetRows).toHaveCount(100);
    await expect(page.getByText("Showing 100 of 101 matching assets", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Load more models" }).click();
    await expect(assetRows).toHaveCount(101);
    await expect(page.getByText("Showing 101 of 101 matching assets", { exact: true })).toBeVisible();
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("editor panels collapse and resize independently at dense desktop sizes", async ({ page }) => {
  const showroom = await createShowroom(page, `UX layout ${Date.now()}`);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    const left = page.locator(".v2-sidebar");
    const right = page.locator(".v2-inspector");
    await expect(left).toHaveCSS("width", "280px");
    await expect(right).toHaveCSS("width", "320px");
    await page.getByRole("button", { name: "Collapse Showroom assets and scene" }).click();
    await expect(left).toHaveCSS("width", "38px");
    await page.getByRole("button", { name: "Collapse Showroom inspector" }).click();
    await expect(right).toHaveCSS("width", "38px");
    await expect(page.locator(".v2-panel-resize-handle--right")).toHaveCount(0);
    await page.getByRole("button", { name: "Expand Showroom assets and scene" }).click();
    const handle = page.locator(".v2-panel-resize-handle--left");
    await handle.focus();
    await page.keyboard.press("ArrowRight");
    await expect(left).toHaveCSS("width", "300px");

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator(".v2-viewport")).toBeVisible();
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("in-editor visitor preview uses the local draft and restores authoring chrome on exit", async ({ page }) => {
  const showroom = await createShowroom(page, `UX visitor preview ${Date.now()}`);
  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expandWorkspaceTabs(page);
    await page.getByRole("button", { name: "Assets", exact: true }).click();
    await page.locator(".v2-library-item").first().getByRole("button", { name: /Add/ }).click();
    await expect(page.getByText("Placements (1)", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("group", { name: "More" }).getByRole("button", { name: "Preview here" }).click();
    await expect(page.locator(".v2-visitor-preview-controls")).toContainText("Visitor preview uses your current local draft");
    await expect(page.locator(".v2-sidebar")).toBeHidden();
    await expect(page.locator(".v2-inspector")).toBeHidden();
    await expect(page.locator(".v2-panel-resize-handle").first()).toBeHidden();
    await expect(page.locator(".v2-floating-toolbar")).toBeHidden();
    await expect(page.locator(".v2-editor-shell")).toHaveClass(/is-visitor-preview/);

    await page.locator(".v2-visitor-preview-controls").getByRole("button", { name: "Exit preview" }).click();
    await expect(page.locator(".v2-sidebar")).toBeVisible();
    await expect(page.locator(".v2-inspector")).toBeVisible();
    await expect(page.getByText("Placements (1)", { exact: true })).toBeVisible();
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("workspace status stays available at narrow desktop width and focuses its first actionable row", async ({ page }) => {
  const showroom = await createShowroom(page, `UX status ${Date.now()}`);
  try {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await page.getByRole("button", { name: "Status", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Status" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Navigation/ })).toBeFocused();
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("draft history shows saved authorship and restores an earlier version without overwriting local work", async ({ page }) => {
  const showroom = await createShowroom(page, `UX history ${Date.now()}`);
  try {
    const first = await page.request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
      headers,
      data: {
        version: showroom.draft.version,
        config: { ...showroom.draft.configSnapshot, roomConfig: showroom.draft.configSnapshot.roomConfig ?? {}, description: "First history revision" },
      },
    });
    expect(first.ok()).toBe(true);
    const firstDraft = await first.json();
    const second = await page.request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
      headers,
      data: {
        version: firstDraft.version,
        config: { ...firstDraft.configSnapshot, description: "Second history revision" },
      },
    });
    expect(second.ok()).toBe(true);

    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await page.getByRole("button", { name: "Show draft history" }).click();
    const history = page.getByRole("region", { name: "Draft history" });
    await expect(history.getByText("Version 3", { exact: true })).toBeVisible();
    await expect(history.getByRole("button", { name: "Restore version 2" })).toBeEnabled();
    await history.getByRole("button", { name: "Restore version 2" }).click();
    const dialog = page.getByRole("dialog", { name: "Restore version 2?" });
    await expect(dialog).toBeVisible();
    const restoreResponse = page.waitForResponse((response) => response.url().includes(`/draft-revisions/`) && response.url().endsWith("/restore") && response.request().method() === "POST");
    await dialog.getByRole("button", { name: "Restore version" }).click();
    expect((await restoreResponse).ok()).toBe(true);
    await expect(history.getByText("Version 4", { exact: true })).toBeVisible();
    const restored = await page.request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
    expect((await restored.json()).draft.configSnapshot.description).toBe("First history revision");
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("showroom editor has no WCAG A/AA axe violations", async ({ page }) => {
  const showroom = await createShowroom(page, `UX A11y ${Date.now()}`);
  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expect(page.locator(".v2-editor-shell")).toBeVisible();
    const results = await new AxeBuilder({ page })
      .include(".v2-editor-shell")
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("showroom editor keeps inspector compact while long placement lists scroll", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const showroom = await createShowroom(page, `UX Scroll ${Date.now()}`);
  const placements = Array.from({ length: 14 }, (_, index) => ({
    id: `scroll-placement-${index}`,
    localId: `scroll-placement-${index}`,
    assetId: null,
    linkedProductId: null,
    instanceLabel: `Scrollable placement ${index + 1}`,
    position: [index, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    isInteractive: false,
    editorLocked: false,
  }));
  const saved = await page.request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
    headers,
    data: {
      version: showroom.draft.version,
      config: { ...showroom.draft.configSnapshot, placements },
    },
  });
  expect(saved.ok()).toBe(true);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await expect(page.locator(".v2-outliner")).toBeVisible();
    expect(await canScroll(page.locator(".v2-outliner"))).toBe(true);
    await expect(page.getByRole("complementary", { name: "Showroom inspector" })).toBeVisible();
    expect(await page.locator(".v2-inspector").evaluate((element) => element.getBoundingClientRect().bottom <= window.innerHeight)).toBe(true);
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

test("scene rows, action menu, search, sections and locked transform stay compact", async ({ page }) => {
  // Preserve the complete interaction sequence and leave enough time for its
  // fixture cleanup when the CI software renderer is saturated.
  test.setTimeout(180_000);
  const showroom = await createShowroom(page, `UX Populated ${Date.now()}`);
  const placements = Array.from({ length: 5 }, (_, index) => ({
    id: `ux-placement-${index}`,
    localId: `ux-placement-${index}`,
    assetId: null,
    linkedProductId: null,
    instanceLabel: index === 0
      ? "A very long decorative placement label that must never cover row actions"
      : `Placement ${index + 1}`,
    position: [index, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    isInteractive: index !== 0,
    editorLocked: index === 0,
  }));
  const saved = await page.request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
    headers,
    data: {
      version: showroom.draft.version,
      config: { ...showroom.draft.configSnapshot, placements },
    },
  });
  expect(saved.ok()).toBe(true);

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    const search = page.getByRole("searchbox", { name: "Search placements" });
    await expect(search).toBeVisible();
    await search.fill("Placement 5");
    await expect(page.locator(".v2-tree-row")).toHaveCount(1);
    await search.fill("");

    const lockedRow = page.locator(".v2-tree-row", { hasText: "A very long decorative" });
    await expect(lockedRow).toBeVisible();
    const rowLayout = await lockedRow.evaluate((row) => {
      const select = row.querySelector(".v2-tree-select").getBoundingClientRect();
      const firstAction = row.querySelector("button[aria-label='Hide placement']").getBoundingClientRect();
      return { selectRight: select.right, firstActionLeft: firstAction.left };
    });
    expect(rowLayout.selectRight).toBeLessThanOrEqual(rowLayout.firstActionLeft);
    await expect(lockedRow.getByRole("button", { name: /More actions/ })).toBeVisible();
    await lockedRow.getByRole("button", { name: /More actions/ }).click();
    await expect(page.getByRole("menuitem", { name: "Duplicate" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Duplicate" })).not.toBeVisible();

    await lockedRow.locator(".v2-tree-select").click();
    await expect(page.getByRole("complementary", { name: "Showroom inspector" }).getByRole("button", { name: "Unlock placement" })).toBeVisible();
    await expect(page.locator(".v2-locked-transform input[type=number]")).toHaveCount(0);
    await expect(page.getByText("Product link", { exact: true })).not.toBeVisible();

    await page.getByRole("button", { name: "Collapse Showroom inspector" }).click();
    // Change away from the already-selected locked row before selecting it
    // again, so the collapsed-inspector activity signal has a real event.
    // Record the 1.8s pulse in the DOM so a slow renderer round trip cannot
    // miss the actual class transition before Playwright reads it back.
    const collapsedInspector = page.locator(".v2-inspector.is-collapsed");
    await collapsedInspector.evaluate((element) => {
      const observer = new MutationObserver(() => {
        if (element.classList.contains("has-activity")) {
          element.setAttribute("data-e2e-activity-observed", "true");
          observer.disconnect();
        }
      });
      observer.observe(element, { attributes: true, attributeFilter: ["class"] });
    });
    await page.locator(".v2-tree-row", { hasText: "Placement 2" }).locator(".v2-tree-select").click();
    await lockedRow.locator(".v2-tree-select").click();
    await expect(collapsedInspector).toHaveAttribute("data-e2e-activity-observed", "true");
    await page.getByRole("button", { name: "Expand Showroom inspector" }).click();

    const identity = page.getByRole("button", { name: /Identity & role/ });
    await expect(identity).toHaveAttribute("aria-expanded", "true");
    await identity.click();
    await expect(identity).toHaveAttribute("aria-expanded", "false");
    await page.locator(".v2-tree-row", { hasText: "Placement 2" }).locator(".v2-tree-select").click();
    await expect(page.getByRole("button", { name: /Identity & role/ })).toHaveAttribute("aria-expanded", "false");

    const placementTwo = page.locator(".v2-tree-row", { hasText: "Placement 2" });
    await placementTwo.getByRole("button", { name: /More actions/ }).click();
    await page.getByRole("menuitem", { name: "Duplicate" }).click();
    await expect(page.locator(".v2-tree-row")).toHaveCount(6);
    const duplicate = page.locator(".v2-tree-row", { hasText: "Placement 2 copy" });
    await duplicate.getByRole("button", { name: /More actions/ }).click();
    await page.getByRole("menuitem", { name: "Remove" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
    await expect(page.locator(".v2-tree-row")).toHaveCount(5);

    // The persistent drag/zoom hint was deliberately removed: it duplicated
    // toolbar/status guidance and obstructed the editor canvas.
    await expect(page.locator(".v2-canvas-hint")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Viewport mode: Studio" })).toBeVisible();
    await page.getByRole("button", { name: "Viewport mode: Studio" }).click();
    await expect(page.getByRole("button", { name: "Viewport mode: Technical" })).toBeVisible();
    await expect(page.locator(".v2-statusbar")).toContainText("Technical");
    await expect(page.getByRole("button", { name: "Toggle grid" })).toHaveCount(0);
    await page.getByRole("button", { name: "Canvas options" }).click();
    await expect(page.getByRole("dialog", { name: "Canvas options" })).toBeVisible();
    await page.getByRole("button", { name: "Toggle grid" }).click();
    await expect(page.locator(".v2-statusbar")).toContainText("No grid");
    await expect(page.getByRole("button", { name: "Top view" })).toBeVisible();
    await page.getByRole("button", { name: "Top view" }).click();
    await page.getByRole("button", { name: "Reset view" }).last().click();
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

async function createShowroom(page, name) {
  const response = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name },
  });
  expect(response.ok()).toBe(true);
  return response.json();
}

async function deleteShowroom(page, showroomId) {
  await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroomId}`, { headers });
}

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
  await page.locator(".admin-login-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

async function selectWorkspace(page, name) {
  const tab = page.getByRole("tab", { name, exact: true });
  if (await tab.isVisible()) {
    await tab.click();
    return;
  }
  await page.getByRole("button", { name: /^Workspace:/ }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function selectLookSection(page, name) {
  const tabs = page.getByRole("tablist", { name: "Look sections" });
  if (await tabs.isVisible()) {
    await tabs.getByRole("tab", { name, exact: true }).click();
    return;
  }
  await page.locator(".v2-workspace-compact").getByRole("button", { name: /^Look:/ }).click();
  await page.getByRole("menu", { name: "Look sections" }).getByRole("menuitem", { name, exact: true }).click();
}

async function expandWorkspaceTabs(page) {
  const sceneTab = page.getByRole("tab", { name: "Scene", exact: true });
  if (await sceneTab.isVisible()) return;
  await page.locator(".v2-panel-resize-handle--left").focus();
  await page.keyboard.press("ArrowRight");
  await expect(sceneTab).toBeVisible();
}

async function canScroll(locator) {
  return locator.evaluate((element) => {
    element.scrollTop = 0;
    const maxScroll = element.scrollHeight - element.clientHeight;
    if (maxScroll <= 0) return false;
    element.scrollTop = maxScroll;
    return element.scrollTop > 0;
  });
}
