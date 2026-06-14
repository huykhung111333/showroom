import { expect, test } from "@playwright/test";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;
const headers = { "x-admin-api-key": "test-admin-key" };

async function openAdmin(page, path) {
  await page.goto(path);
  await page.getByLabel("Admin API Key").fill("test-admin-key");
  await page.getByRole("button", { name: "Save Key" }).click();
}

test("Phase 3 editor authoring flow saves a complete snapshot", async ({ page }) => {
  test.setTimeout(90_000);
  const created = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers,
    data: { name: `Phase 3 E2E ${Date.now()}` },
  });
  expect(created.ok()).toBe(true);
  const showroom = await created.json();
  const consoleErrors = [];
  const failedResponses = [];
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

    page.once("dialog", async (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Duplicate", exact: true }).click();
    await expect(page.getByText("Products (3)")).toBeVisible();
    await expect(page.locator(".v2-inspector-title")).toHaveText("Modern Chair (2)");

    page.once("dialog", async (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByText("Products (2)")).toBeVisible();

    const saveButton = page.getByRole("button", { name: "Save complete snapshot" });
    await expect(saveButton).toBeEnabled();
    const [, snapshotResponse] = await Promise.all([
      saveButton.click(),
      page.waitForResponse((response) =>
        response.url().endsWith(`/api/admin/showrooms/${showroom.id}/snapshot`),
      { timeout: 10_000 }),
    ]);
    expect(snapshotResponse.ok()).toBe(true);
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByText("2 placements", { exact: true })).toBeVisible();
    await expect(page.getByText("Products (2)")).toBeVisible();

    expect(failedResponses).toEqual([]);
    expect(consoleErrors).toEqual([]);
  } finally {
    await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, {
      headers,
      timeout: 5_000,
    });
  }
});
