import { expect, test } from "@playwright/test";
import { Buffer } from "node:buffer";
import process from "node:process";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;

async function openAdmin(page, path) {
  await page.goto(path);
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-key-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

test("structured product editors render and protect references and JSON state", async ({ page }) => {
  await openAdmin(page, "/admin/products/chair/edit");
  await expect(page.getByRole("heading", { name: "Edit Product: chair" })).toBeVisible();

  const colors = page.getByRole("group", { name: "Colors" });
  const materials = page.getByRole("group", { name: "Materials" });
  const hotspots = page.getByRole("group", { name: "Hotspots" });
  const tourSteps = page.getByRole("group", { name: "Tour Steps" });
  await expect(colors.locator(".admin-record")).toHaveCount(3);
  await expect(materials.locator(".admin-record")).toHaveCount(4);
  await expect(hotspots.locator(".admin-record")).toHaveCount(3);
  await expect(tourSteps.locator(".admin-record")).toHaveCount(3);

  await colors.getByRole("button", { name: "Add Color" }).click();
  await expect(colors.locator(".admin-record")).toHaveCount(4);
  const newColor = colors.locator(".admin-record").last();
  await newColor.getByLabel("Label").fill("Smoke color");
  await newColor.getByRole("button", { name: "Delete" }).click();
  await expect(colors.locator(".admin-record")).toHaveCount(3);

  const defaultColor = colors.locator(".admin-record").first();
  await defaultColor.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("alert")).toContainText("Default color must reference");

  await materials.getByRole("button", { name: "Add Material" }).click();
  const newMaterial = materials.locator(".admin-record").last();
  await newMaterial.getByLabel(/Roughness/).fill("0.7");
  await newMaterial.getByRole("button", { name: "Delete" }).click();

  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("tour steps reference");
    await dialog.accept();
  });
  await hotspots.locator(".admin-record").first().getByRole("button", { name: "Delete" }).click();
  await expect(hotspots.locator(".admin-record")).toHaveCount(3);

  const hotspotSelect = tourSteps.locator(".admin-record").first().getByLabel("Hotspot");
  await hotspotSelect.selectOption("finish");
  await expect(hotspotSelect).toHaveValue("finish");
  await tourSteps.locator(".admin-record").first().getByRole("button", { name: "Move down" }).click();

  await tourSteps.getByRole("button", { name: "Advanced JSON" }).click();
  const tourJson = tourSteps.getByLabel("tourSteps Advanced JSON");
  const parsedTour = JSON.parse(await tourJson.inputValue());
  expect(parsedTour.map((step) => step.order)).toEqual([0, 1, 2]);

  await tourJson.fill("{ invalid");
  await tourSteps.getByRole("button", { name: "Apply JSON" }).click();
  await expect(tourSteps.getByRole("alert")).toContainText("valid JSON");
  await tourSteps.getByRole("button", { name: "Close Advanced JSON" }).click();
  await expect(tourSteps.locator(".admin-record")).toHaveCount(3);
});

test("environment admin create, edit, list, and delete flow", async ({ page }) => {
  const id = `e2e-${Date.now()}`;
  await openAdmin(page, "/admin/environments/new");

  await page.getByLabel("ID").fill(id);
  await page.getByLabel("Name").fill("E2E Environment");
  await page.getByLabel("HDR asset key").fill("hdr/studio.hdr");
  await page.getByLabel("Ambient intensity").fill("0.6");
  await page.getByLabel("Directional intensity").fill("1.1");
  await page.getByRole("button", { name: "Create Environment" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/environments/${id}/edit`));
  await expect(page.getByText("Created successfully.")).toBeVisible();

  await page.getByLabel("Name").fill("Updated E2E Environment");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByText("Saved successfully.")).toBeVisible();

  await page.getByRole("button", { name: "Environments" }).click();
  await expect(page.getByRole("cell", { name: "Updated E2E Environment" })).toBeVisible();
  await page.getByRole("row", { name: new RegExp(id) }).getByRole("button", { name: "Edit" }).click();

  await page.getByRole("button", { name: "Delete Environment" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/environments\?message=/);
  await expect(page.getByText("Environment deleted.")).toBeVisible();
});

test("admin displays backend request IDs", async ({ page }) => {
  await page.route("**/api/admin/environments/studio", async (route) => {
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ message: "Backend validation failed", requestId: "request-e2e-123" }),
    });
  });
  await openAdmin(page, "/admin/environments/studio/edit");
  await expect(page.getByText(/Request ID:/).locator("..")).toContainText("request-e2e-123");
});

test("audit log is authenticated, read-only, and supports filters and pagination", async ({ page }) => {
  await page.route("**/api/admin/audit-events**", (route) => {
    expect(route.request().method()).toBe("GET");
    expect(route.request().headers()["authorization"]).toMatch(/^Bearer .+/);
    const offset = Number(new URL(route.request().url()).searchParams.get("offset") ?? 0);
    return route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
      items: [{
        id: "audit-1",
        action: "product.publish",
        targetType: "Product",
        targetId: "chair",
        actor: "admin-api-key",
        success: true,
        requestId: "request-audit-1",
        metadata: { resultStatus: "PUBLISHED" },
        timestamp: "2026-06-13T12:00:00.000Z",
      }],
        pagination: { limit: 25, offset, total: 30, nextOffset: offset === 0 ? 25 : null },
      }),
    });
  });
  await openAdmin(page, "/admin/audit-events");
  await expect(page.getByRole("heading", { name: "Audit Events" })).toBeVisible();
  await expect(page.getByRole("row", { name: /product.publish/ })).toContainText("request-audit-1");
  await page.getByLabel("Result").selectOption("true");
  await expect(page).toHaveURL(/success=true/);
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/offset=25/);
});

test("asset admin create, validate, edit, list, and delete flow", async ({ page }) => {
  const key = `models/e2e-missing-${Date.now()}.glb`;
  await openAdmin(page, "/admin/assets/new");
  await page.getByLabel("Storage key").fill(key);
  await page.getByLabel("Kind").selectOption("MODEL");
  await page.getByRole("button", { name: "Create Asset" }).click();
  await expect(page).toHaveURL(/\/admin\/assets\/.+\/edit/);
  await expect(page.getByText("Created successfully.")).toBeVisible();

  await page.getByRole("button", { name: "Validate Asset" }).click();
  await expect(page.getByText("Validation completed.")).toBeVisible();
  await expect(page.getByText("MISSING", { exact: true })).toBeVisible();
  await expect(page.locator(".admin-json-output")).toContainText("FILE_MISSING");

  await page.getByRole("button", { name: "Assets" }).click();
  await expect(page.getByRole("row", { name: new RegExp(key) })).toContainText("MISSING");
  await expect(page.locator(".badge--ready").first()).toBeVisible();

  await page.getByRole("row", { name: new RegExp(key) }).getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Delete Asset" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/assets\?message=/);
});

test("asset upload shows unsupported local provider message", async ({ page }) => {
  await openAdmin(page, "/admin/assets/upload");
  await expect(page.getByText(/Direct upload is not available with the local storage provider/)).toBeVisible();
});

test("asset upload validates files and completes READY with mocked progress", async ({ page }) => {
  const asset = uploadAsset("READY");
  await page.route("**/api/admin/uploads/capabilities", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      provider: "r2",
      directUpload: true,
      maxBytesByKind: { MODEL: 1000, HDR: 1000, IMAGE: 1000, OTHER: 1000 },
      presignedUploadTtlSeconds: 900,
    }),
  }));
  await page.route("**/api/admin/uploads", (route) => route.fulfill({
    status: 201,
    contentType: "application/json",
    body: JSON.stringify({
      asset: { ...asset, status: "PENDING" },
      upload: {
        url: "https://upload.invalid/model",
        method: "PUT",
        headers: { "Content-Type": "model/gltf-binary", "If-None-Match": "*" },
        expiresIn: 900,
      },
    }),
  }));
  await page.route("https://upload.invalid/**", (route) => route.fulfill({ status: 200, body: "" }));
  await page.route("**/api/admin/uploads/asset-upload/complete", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify(asset),
  }));

  await openAdmin(page, "/admin/assets/upload");
  await page.getByLabel("File").setInputFiles({
    name: "binhhoa.glb",
    mimeType: "model/gltf-binary",
    buffer: Buffer.from("glTF00000000"),
  });
  await expect(page.getByRole("alert")).toContainText("Enter a slug");
  await page.getByLabel("Product/environment slug").fill("binh hoa");
  await expect(page.getByLabel("Relative key")).toHaveValue("products/binh-hoa/models/model-v1.glb");
  await page.getByRole("button", { name: "Upload Asset" }).click();
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();
  await expect(page.getByText("Size: 12 B")).toBeVisible();
});

test("asset upload surfaces INVALID completion and backend request IDs", async ({ page }) => {
  await page.route("**/api/admin/uploads/capabilities", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      provider: "r2",
      directUpload: true,
      maxBytesByKind: { MODEL: 10, HDR: 10, IMAGE: 10, OTHER: 10 },
      presignedUploadTtlSeconds: 900,
    }),
  }));
  await openAdmin(page, "/admin/assets/upload");
  await page.getByLabel("File").setInputFiles({
    name: "large.glb",
    mimeType: "model/gltf-binary",
    buffer: Buffer.from("glTF-too-large"),
  });
  await page.getByLabel("Product/environment slug").fill("large");
  await expect(page.getByRole("alert")).toContainText("configured size limit");

  await page.route("**/api/admin/uploads", (route) => route.fulfill({
    status: 400,
    contentType: "application/json",
    body: JSON.stringify({ message: "Upload validation failed", requestId: "upload-request-123" }),
  }));
  await page.getByLabel("File").setInputFiles({
    name: "small.glb",
    mimeType: "model/gltf-binary",
    buffer: Buffer.from("glTF"),
  });
  await page.getByRole("button", { name: "Upload Asset" }).click();
  await expect(page.getByRole("alert")).toContainText("upload-request-123");
});

test("product and environment editors offer only correctly typed assets", async ({ page }) => {
  await openAdmin(page, "/admin/products/chair/edit");
  const modelSelect = page.getByLabel("Select MODEL asset");
  await expect(modelSelect.locator("option").first()).toContainText("Enter a key manually");
  await expect(modelSelect.locator("option", { hasText: "models/product.glb" })).toHaveCount(1);
  await expect(modelSelect.locator("option", { hasText: "hdr/studio.hdr" })).toHaveCount(0);
  await expect(page.getByText("READY", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Environments" }).click();
  await page.locator("tr", { hasText: "studio" }).getByRole("button", { name: "Edit" }).click();
  const hdrSelect = page.getByLabel("Select HDR asset");
  await expect(hdrSelect.locator("option", { hasText: "hdr/studio.hdr" })).toHaveCount(1);
  await expect(hdrSelect.locator("option", { hasText: "models/product.glb" })).toHaveCount(0);
});

test("publish validation explains non-ready model assets", async ({ page }) => {
  const id = `asset-publish-${Date.now()}`;
  const headers = { "x-admin-api-key": "test-admin-key" };
  const create = await page.request.post(`${API_BASE_URL}/api/products/with-config`, {
    headers,
    data: createProductConfig(id, `models/${id}.glb`),
  });
  expect(create.ok()).toBe(true);
  const createdProduct = await create.json();
  try {
    await openAdmin(page, "/admin/products");
    const row = page.locator("tr", { hasText: id });
    await row.getByRole("button", { name: "Publish" }).click();
    await expect(page.getByRole("alert")).toContainText("currently MISSING");
  } finally {
    await page.request.delete(`${API_BASE_URL}/api/products/${id}`, { headers });
    await page.request.delete(`${API_BASE_URL}/api/admin/assets/${createdProduct.modelAsset.id}`, { headers });
  }
});

function createProductConfig(id, modelUrl) {
  const hotspotId = `${id}-hotspot`;
  return {
    id,
    name: "Missing asset product",
    modelUrl,
    defaultColorId: `${id}-color`,
    defaultMaterialId: `${id}-material`,
    colors: [{ id: `${id}-color`, label: "Color", value: "#123456" }],
    materials: [{ id: `${id}-material`, label: "Material", roughness: 0.5, metalness: 0 }],
    hotspots: [{ id: hotspotId, title: "Hotspot", description: "", markerPosition: [0, 1, 0], cameraPosition: [0, 1, 2], target: [0, 1, 0] }],
    tourSteps: [{ id: `${id}-step`, order: 0, hotspotId, title: "Step", description: "", cameraPosition: [0, 1, 2], target: [0, 1, 0], duration: 1 }],
  };
}

function uploadAsset(status) {
  return {
    id: "asset-upload",
    key: "products/binh-hoa/models/model-v1.glb",
    kind: "MODEL",
    status,
    mimeType: "model/gltf-binary",
    sizeBytes: 12,
    checksum: null,
    metadata: { extension: ".glb", upload: { state: "COMPLETED" } },
    validationErrors: status === "INVALID" ? [{ code: "INVALID_GLB_HEADER", message: "Invalid" }] : null,
    lastValidatedAt: new Date().toISOString(),
    publicUrl: "https://assets.example/products/binh-hoa/models/model-v1.glb",
    referencedBy: [],
  };
}
