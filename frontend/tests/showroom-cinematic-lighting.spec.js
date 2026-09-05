import { expect, test } from "./clean-browser.js";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const headers = { "x-admin-api-key": "test-admin-key" };

test("window daylight and point lights persist through the editor, public API, and viewer", async ({ page }) => {
  // This covers two complete R3 scenes plus editor history under CI SwiftShader.
  // Keep the real interactions while allowing the software renderer to settle.
  test.setTimeout(240_000);
  const showroom = await createShowroom(page, `Cinematic lighting ${Date.now()}`);
  let mutationHeaders = headers;

  try {
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    const csrfCookie = (await page.context().cookies())
      .find((cookie) => cookie.name === "showroom_csrf");
    expect(csrfCookie, "admin login must issue a CSRF cookie").toBeTruthy();
    mutationHeaders = { ...headers, "x-csrf-token": csrfCookie.value };
    const canvas = page.locator("canvas");
    await expect(canvas).toBeVisible();
    await openLightingWorkspace(page);
    const windowDaylight = page.locator(".v2-lighting-preset");
    await windowDaylight.getByRole("button", { name: "Apply" }).click();
    await expect(windowDaylight.getByRole("status")).toHaveText("Active");

    // A newly created ceiling light must be selected as a ceiling light so
    // the inspector can immediately edit it. Undo it to keep this fixture
    // focused on the local-light persistence path below.
    await page.getByRole("button", { name: "Add panel light" }).click();
    await expect(page.getByRole("heading", { name: "Light Inspector" })).toBeVisible();
    await expect(page.locator(".v2-light-inspector select").first()).toHaveValue("panel");
    await page.getByRole("button", { name: "Undo" }).click();

    // The room-lights workflow deliberately collapses when empty. Seed it
    // again before opening its management controls for the local point light.
    await page.getByRole("button", { name: "Add panel light" }).click();
    await openLightingDisclosure(page, "Manage lights");
    await page.getByRole("button", { name: "Add point light" }).click();

    await expect(page.getByText("1/8", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Light Inspector" })).toBeVisible();
    await expect(page.locator(".v2-light-inspector select").first()).toHaveValue("point");
    await expect(page.getByText(/do not cast shadows/)).toBeVisible();

    // Both the preset and the local-light mutation must participate in the
    // editor's normal reversible command history.
    const undo = page.getByRole("button", { name: "Undo" });
    const redo = page.getByRole("button", { name: "Redo" });
    await undo.focus();
    await expect(undo).toBeFocused();
    await page.keyboard.press("Control+Z");
    await expect(page.getByText("0/8", { exact: true })).toBeVisible();
    await undo.focus();
    await expect(undo).toBeFocused();
    await page.keyboard.press("Control+Z");
    await expect(page.getByText("No room lights yet.", { exact: true })).toBeVisible();
    await expect(redo).toBeEnabled();
    await redo.focus();
    await expect(redo).toBeFocused();
    await page.keyboard.press("Control+Shift+Z");
    await expect(
      page.locator(".v2-lighting-room-lights__header").getByText("1 ceiling · 0 local", { exact: true }),
    ).toBeVisible();
    await expect(redo).toBeEnabled();
    await redo.focus();
    await expect(redo).toBeFocused();
    await page.keyboard.press("Control+Shift+Z");
    // Redo remounts the room-light controls collapsed. Its summary remains
    // visible while the per-list 1/8 count is intentionally hidden.
    await expect(
      page.locator(".v2-lighting-room-lights__header").getByText("1 ceiling · 1 local", { exact: true }),
    ).toBeVisible();

    await openLightingDisclosure(page, "Fine-tune lighting");
    const exposure = page.getByRole("spinbutton", { name: "Exposure", exact: true });
    await exposure.fill("1.3");
    // The controlled input may remount after onChange; move focus through the
    // page instead of asking Playwright to blur a potentially detached node.
    await page.keyboard.press("Tab");
    await expect(page.locator(".v2-statusbar")).toContainText(/\d+ calls/);

    const saveResponse = page.waitForResponse(
      (response) => response.request().method() === "PATCH"
        && response.url().endsWith(`/api/admin/showrooms/${showroom.id}/draft`),
    );
    const topbar = page.getByRole("banner");
    await topbar.getByRole("button", { name: "More", exact: true }).click();
    await topbar.getByRole("group", { name: "More" }).getByRole("button", { name: "Save", exact: true }).click();
    const response = await saveResponse;
    expect(response.ok()).toBe(true);
    const body = await response.json();
    const lighting = body.configSnapshot?.lightingConfig;
    expect(lighting.renderProfile).toBe("studio-v2");
    expect(lighting.transparentShadowMode).toBe("pass-through");
    expect(lighting.postProcessing).toMatchObject({
      enabled: true,
      ambientOcclusion: { enabled: true },
      bloom: { enabled: true },
    });
    expect(lighting.localLights).toHaveLength(1);
    expect(lighting.localLights[0]).toMatchObject({
      type: "point",
      decay: 2,
      castShadow: false,
    });

    await page.reload();
    await openLightingWorkspace(page);
    await openLightingDisclosure(page, "Manage lights");
    await expect(page.getByText("1/8", { exact: true })).toBeVisible();
    const refreshedCsrfCookie = (await page.context().cookies())
      .find((cookie) => cookie.name === "showroom_csrf");
    expect(refreshedCsrfCookie, "session refresh must retain a CSRF cookie").toBeTruthy();
    mutationHeaders = { ...headers, "x-csrf-token": refreshedCsrfCookie.value };

    const chairResponse = await page.request.get(`${API_BASE_URL}/api/products/chair`);
    expect(chairResponse.ok(), `fetch chair product: ${await chairResponse.text()}`).toBe(true);
    const { modelAsset } = await chairResponse.json();
    const latestShowroomResponse = await page.request.get(
      `${API_BASE_URL}/api/admin/showrooms/${showroom.id}`,
      { headers },
    );
    expect(
      latestShowroomResponse.ok(),
      `refresh draft revision: ${await latestShowroomResponse.text()}`,
    ).toBe(true);
    const latestShowroom = await latestShowroomResponse.json();
    const placementResponse = await page.request.patch(
      `${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`,
      {
        headers: mutationHeaders,
        data: {
          config: {
            ...latestShowroom.draft.configSnapshot,
            placements: [{
              localId: "cinematic-placement",
              assetId: modelAsset.id,
              position: [0, 0, 0],
              rotation: [0, 0, 0],
              scale: [1, 1, 1],
              visible: true,
              isInteractive: true,
            }],
          },
          version: latestShowroom.draft.version,
        },
      },
    );
    expect(placementResponse.ok(), `save publish fixture: ${await placementResponse.text()}`).toBe(true);

    const publishResponse = await page.request.post(
      `${API_BASE_URL}/api/admin/showrooms/${showroom.id}/publish`,
      { headers: mutationHeaders },
    );
    expect(publishResponse.ok(), `publish showroom: ${await publishResponse.text()}`).toBe(true);

    const publicResponsePromise = page.waitForResponse(
      (response) => response.request().method() === "GET"
        && new URL(response.url()).pathname === `/api/showrooms/${showroom.id}`,
    );
    await page.goto(`/showrooms/${showroom.id}/enter`);
    const publicResponse = await publicResponsePromise;
    expect(publicResponse.ok()).toBe(true);
    const publicShowroom = await publicResponse.json();
    expect(publicShowroom.lightingConfig).toMatchObject({
      renderProfile: "studio-v2",
      transparentShadowMode: "pass-through",
      localLights: [{ type: "point", decay: 2, castShadow: false }],
      postProcessing: {
        enabled: true,
        ambientOcclusion: { enabled: true },
        bloom: { enabled: true },
      },
    });
    const publicCanvas = page.locator(".v2-viewer-shell canvas");
    const fallback = page.locator(".v2-viewer-fallback");
    const rendered = await Promise.race([
      publicCanvas.waitFor({ state: "visible" }).then(() => "canvas"),
      fallback.waitFor({ state: "visible" }).then(async () => (
        `fallback:${await fallback.getAttribute("data-viewer-fallback-reason")}`
      )),
    ]);
    expect(rendered).toBe("canvas");
  } finally {
    await page.request.post(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/status`, {
      headers: mutationHeaders,
      data: { status: "ARCHIVED" },
    }).catch(() => null);
    await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, {
      headers: mutationHeaders,
    }).catch(() => null);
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

async function openLightingWorkspace(page) {
  const workspaceTabs = page.locator(".v2-panel-tabs--workspace");
  if (await workspaceTabs.isVisible()) {
    await workspaceTabs.getByRole("tab", { name: "Look" }).click();
  } else {
    // At compact sidebar widths the workspace switcher shares the page with
    // other menus. Scope the option to its labelled menu so a similarly named
    // Look control cannot leave the editor on the Scene workspace.
    await page.locator(".v2-workspace-compact").getByRole("button", { name: /^Workspace:/ }).click();
    await page
      .getByRole("menu", { name: "Showroom authoring workspaces" })
      .getByRole("menuitem", { name: "Look" })
      .click();
  }
  const lookSections = page.locator(".v2-panel-context-actions").filter({ has: page.getByRole("tab", { name: "Lighting" }) });
  if (await lookSections.isVisible()) {
    await lookSections.getByRole("tab", { name: "Lighting" }).click();
  } else {
    await page.locator(".v2-workspace-compact").getByRole("button", { name: /^Look:/ }).click();
    await page
      .getByRole("menu", { name: "Look sections" })
      .getByRole("menuitem", { name: "Lighting" })
      .click();
  }
  await expect(page.locator(".v2-lighting-preset")).toBeVisible();
}

async function openLightingDisclosure(page, label) {
  await page.locator(".v2-lighting-disclosure > summary").filter({ hasText: label }).click();
}

async function createShowroom(page, name) {
  const created = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name },
  });
  expect(created.ok()).toBe(true);
  return created.json();
}
