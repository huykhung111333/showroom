import { expect, test } from "./clean-browser.js";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const headers = { "x-admin-api-key": "test-admin-key" };

test("window daylight and point lights save, render and reload through the editor", async ({ page }) => {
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
    const pipelineRequests = [];
    page.on("response", (response) => {
      if (response.url().includes("ShowroomPostProcessingPipeline")) {
        pipelineRequests.push(response.url());
      }
    });
    expect(pipelineRequests).toHaveLength(0);

    await page.getByRole("tab", { name: "Lights" }).click();
    const pipelineLoaded = page.waitForResponse(
      (response) => response.url().includes("ShowroomPostProcessingPipeline"),
    );
    await page.getByRole("button", { name: "Window daylight" }).click();
    await pipelineLoaded;

    // A newly created ceiling light must be selected as a ceiling light so
    // the inspector can immediately edit it. Undo it to keep this fixture
    // focused on the local-light persistence path below.
    await page.getByRole("button", { name: "Add panel light at view center" }).click();
    await expect(page.getByRole("heading", { name: "Light Inspector" })).toBeVisible();
    await expect(page.locator(".v2-light-inspector select").first()).toHaveValue("panel");
    await page.getByRole("button", { name: "Undo" }).click();

    await page.getByRole("button", { name: "Add point light" }).click();

    await expect(page.getByText("1/8", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Light Inspector" })).toBeVisible();
    await expect(page.locator(".v2-light-inspector select").first()).toHaveValue("point");
    await expect(page.getByText(/do not cast shadows/)).toBeVisible();

    // Both the preset and the local-light mutation must participate in the
    // editor's normal reversible command history.
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("0/8", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: "Redo" }).click();
    await page.getByRole("button", { name: "Redo" }).click();
    await expect(page.getByText("1/8", { exact: true })).toBeVisible();

    const exposure = page.getByRole("spinbutton", { name: "Exposure", exact: true });
    await exposure.fill("1.3");
    await exposure.blur();
    await expect(page.locator(".v2-statusbar")).toContainText(/\d+ calls/);
    expect(pipelineRequests).toHaveLength(1);

    const saveResponse = page.waitForResponse(
      (response) => response.request().method() === "PATCH"
        && response.url().endsWith(`/api/admin/showrooms/${showroom.id}/draft`),
    );
    await page.getByRole("banner").getByRole("button", { name: "Save", exact: true }).click();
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
    await page.getByRole("tab", { name: "Lights" }).click();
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
    await expect(page.locator(".v2-viewer-shell canvas")).toBeVisible();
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

async function createShowroom(page, name) {
  const created = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name },
  });
  expect(created.ok()).toBe(true);
  return created.json();
}
