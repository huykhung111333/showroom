import { expect, test } from "@playwright/test";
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
    await expect(page.getByRole("button", { name: "Scene" })).toBeVisible();

    await page.getByTitle("Navigation").click();
    const spawnSection = page.locator(".v2-lp-section", { hasText: "Spawn point" });
    await expect(spawnSection).toBeVisible();

    const xInput = spawnSection.getByLabel("X").first();
    await xInput.fill("3");
    await xInput.press("Tab");
    await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();

    const saveResponse = waitForDraftSave(page, showroom.id);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const saved = await saveResponse;
    expect(saved.ok()).toBe(true);
    const savedBody = await saved.json();
    expect(savedBody.configSnapshot?.roomConfig?.spawnPoint?.position?.[0]).toBe(3);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("button", { name: "Scene" })).toBeVisible();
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
    await expect(page.getByRole("button", { name: "Scene" })).toBeVisible();

    await page.getByRole("button", { name: "Assets", exact: true }).click();
    const assets = page.locator(".v2-library-item");
    await expect(assets.first()).toBeVisible({ timeout: 10_000 });
    await assets.first().getByRole("button", { name: /Add/ }).click();

    await page.getByRole("button", { name: "Assets", exact: true }).click();
    await expect(assets.first()).toBeVisible({ timeout: 10_000 });
    await assets.first().getByRole("button", { name: /Add/ }).click();

    await page.getByRole("button", { name: "Scene" }).click();
    await expect(page.getByText("Placements (2)")).toBeVisible();
    await expect(page.getByText("Unsaved changes", { exact: true })).toBeVisible();

    const saveResponse = waitForDraftSave(page, showroom.id);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    expect((await saveResponse).ok()).toBe(true);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    const saved = await page.request.get(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, { headers });
    expect(saved.ok()).toBe(true);
    const savedBody = await saved.json();
    expect(savedBody.draft?.configSnapshot?.placements?.length).toBe(2);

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
  await page.locator(".admin-key-screen").waitFor({ state: "hidden", timeout: 10_000 });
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
    errors.push(message.text());
  });
  return { values: () => errors };
}

function collectFailedResponses(page) {
  const failed = [];
  page.on("response", (response) => {
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
  });
  return { values: () => failed };
}

async function deleteShowroomBestEffort(page, showroomId) {
  await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroomId}`, {
    headers,
    timeout: 5_000,
  }).catch(() => null);
}
