import { expect, test } from "./clean-browser.js";
import process from "node:process";

const BACKEND = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;

function fulfillShowroomCatalog(route, sourceItems) {
  const url = new URL(route.request().url());
  const q = url.searchParams.get("q")?.toLowerCase() ?? "";
  const type = url.searchParams.get("type") ?? "";
  const sort = url.searchParams.get("sort") ?? "newest";
  const limit = Number(url.searchParams.get("limit") ?? 50);
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const items = sourceItems
    .filter((item) => (!q || `${item.name} ${item.description}`.toLowerCase().includes(q)) && (!type || item.spaceType === type))
    .sort((a, b) => sort === "name-asc" ? a.name.localeCompare(b.name) : sort === "name-desc" ? b.name.localeCompare(a.name) : 0);
  return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: items.slice(offset, offset + limit), total: items.length, limit, offset }) });
}

test("landing and product list render published products", async ({ page }) => {
  const moduleRequests = [];
  page.on("request", (request) => moduleRequests.push(request.url()));

  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Đừng chỉ xem. Hãy bước vào." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Một chuyến tham quan, theo nhịp của bạn." })).toBeVisible();
  await expect(page.locator(".public-landing-journey-list")).toBeVisible();
  await expect(page.locator(".public-landing .public-products-card")).toHaveCount(2);
  expect(moduleRequests.some((url) => url.includes("/src/ShowroomBootstrap.jsx"))).toBe(false);
  expect(moduleRequests.some((url) => url.includes("/src/admin/"))).toBe(false);

  await page.getByRole("link", { name: "Sản phẩm", exact: true }).click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("heading", { name: "Khám phá sản phẩm của chúng tôi" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sản phẩm", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByLabel("Đường dẫn điều hướng")).toContainText("Trang chủ");
  await expect(page.locator(".public-catalog-card")).toHaveCount(2);
});

test("landing page sends a ready featured showroom straight to its 3D experience", async ({ page }) => {
  await page.route("**/api/showrooms?*", (route) => fulfillShowroomCatalog(route, [
    {
      id: "test-showroom",
      slug: "test-showroom",
      name: "[TEST] Showroom 001",
      description: "Fixture content that must never be promoted on the landing page.",
      spaceType: "INFINITE_STUDIO",
      thumbnailUrl: "/images/test-showroom.png",
      placementCount: 1,
    },
    {
      id: "studio-loft",
      slug: "studio-loft",
      name: "Studio Loft",
      description: "A composed space for products worth exploring.",
      spaceType: "INFINITE_STUDIO",
      thumbnailUrl: "/images/studio-loft.png",
      placementCount: 3,
    },
  ]));
  await page.goto("/");

  await expect(page.getByRole("link", { name: /Bước vào không gian này/ })).toHaveAttribute("href", "/showrooms/studio-loft/enter");
  await expect(page.locator(".public-landing-featured__action")).toHaveAttribute("href", "/showrooms/studio-loft/enter");
  await expect(page.getByText("[TEST] Showroom 001")).toHaveCount(0);
  await expect(page.locator(".public-landing-journey-step")).toHaveCount(3);
  await expect(page.getByRole("heading", { name: "Không gian không chỉ để ngắm." })).toBeVisible();

  await page.getByLabel("Tìm trong các trải nghiệm").fill("chair");
  await page.getByRole("button", { name: "Tìm cảm hứng", exact: true }).click();
  await expect(page).toHaveURL(/\/products\?q=chair$/);
  await expect(page.locator(".public-catalog-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
});

test("catalog product cards open a full 3D experience inside the quick-view modal", async ({ page }) => {
  const configRequests = [];
  // Runtime-path counters are asynchronous analytics and are outside this
  // interaction flow; keep a product swap from making that fire-and-forget
  // request a source of unrelated browser-runtime failures.
  await page.route("**/api/products/*/runtime-mode", (route) => route.fulfill({ status: 204 }));
  page.on("request", (request) => {
    if (request.url().includes("/config")) configRequests.push(request.url());
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/products");
  await page.locator(".public-products-card").filter({ hasText: "Modern Chair" }).locator(".public-products-card__link").click();
  await expect(page).toHaveURL(/\/products\?preview=chair$/);
  await expect(page.getByRole("dialog", { name: /Modern Chair/ })).toBeVisible();
  await expect(page.locator(".public-product-quick-view .public-product-viewer--quick-view-full")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".public-product-quick-view .pv-quick-view-left-rail")).toBeVisible();
  await expect(page.locator(".public-product-quick-view .pv-left-panel--quick-rail")).toBeVisible();
  await expect(page.locator(".public-product-quick-view .pv-quick-view-left-rail .pv-info-panel--compact")).toHaveCount(1);
  await expect(page.locator(".public-product-quick-view .pv-info-heading")).toHaveCount(0);
  const controls = page.locator(".public-product-quick-view .pv-left-panel--quick-rail");
  const annotationNav = page.locator(".public-product-quick-view .pv-annotation-nav");
  await expect(controls).toHaveCSS("position", "static");
  const controlsBox = await controls.boundingBox();
  expect(controlsBox).not.toBeNull();
  const quickRail = page.locator(".public-product-quick-view .pv-quick-view-left-rail");
  const hotspotDetail = page.locator(".public-product-quick-view .pv-hotspot-detail");
  const quickStage = page.locator(".public-product-quick-view .pv-canvas");
  const quickViewDialog = page.getByRole("dialog", { name: /Modern Chair/ });
  await expect(annotationNav).toHaveCount(1);
  await expect(annotationNav.getByRole("button", { name: /Tổng quan|Overview/ })).toHaveCount(1);
  await expect(hotspotDetail).toHaveCount(0);
  await expect(page.locator(".public-product-quick-view .pv-recommendation-panel--catalog")).toBeVisible();
  await expect(page.locator(".public-product-quick-view .pv-recommendation-card--visual")).toHaveCount(1);
  await expect(page.locator(".public-product-quick-view .pv-toolbar button")).toHaveCount(4);
  await expect(page.locator(".public-product-quick-view__details")).toBeVisible();
  expect(await page.locator(".public-product-quick-view__details").evaluate((details) => details.parentElement?.classList.contains("public-product-quick-view__primary"))).toBe(true);
  expect(await quickViewDialog.evaluate((dialog) => dialog.scrollHeight === dialog.clientHeight)).toBe(true);
  expect(await page.locator(".public-product-quick-view__content").evaluate((content) => content.scrollHeight > content.clientHeight)).toBe(true);
  await expect(page.getByRole("dialog", { name: /Modern Chair/ }).getByRole("link", { name: /full viewer|3D/ })).toHaveCount(0);
  expect(configRequests.some((url) => url.endsWith("/api/products/chair/config"))).toBe(true);

  await controls.getByRole("button", { name: /Thu gọn điều khiển/ }).click();
  await expect(quickRail).toHaveClass(/is-collapsed/);
  await expect(page.locator(".public-product-quick-view .pv-quick-view-left-rail .pv-info-panel--compact")).toHaveCount(0);
  await controls.getByRole("button", { name: /Mở rộng điều khiển/ }).click();
  await expect(page.locator(".public-product-quick-view .pv-quick-view-left-rail .pv-info-panel--compact")).toHaveCount(1);

  await page.setViewportSize({ width: 375, height: 720 });
  const [phoneRailBox, phoneStageBox, phoneRecommendationsBox] = await Promise.all([
    quickRail.boundingBox(),
    quickStage.boundingBox(),
    page.locator(".public-product-quick-view .pv-recommendation-panel--catalog").boundingBox(),
  ]);
  const phoneViewerStageBox = await page.locator(".public-product-quick-view__viewer-stage").boundingBox();
  expect(phoneRailBox).toBeNull();
  expect(phoneStageBox).not.toBeNull();
  expect(phoneViewerStageBox).not.toBeNull();
  expect(phoneRecommendationsBox).not.toBeNull();
  expect(phoneStageBox.x).toBe(phoneViewerStageBox.x);
  expect(phoneStageBox.width).toBe(phoneViewerStageBox.width);
  expect(phoneStageBox.y + phoneStageBox.height).toBeLessThanOrEqual(phoneRecommendationsBox.y - 4);

  await page.setViewportSize({ width: 1024, height: 900 });
  const [intermediateStageBox, intermediateRecommendationsBox] = await Promise.all([
    page.locator(".public-product-quick-view__viewer-stage").boundingBox(),
    page.locator(".public-product-quick-view .pv-recommendation-panel--catalog").boundingBox(),
  ]);
  expect(intermediateStageBox).not.toBeNull();
  expect(intermediateRecommendationsBox).not.toBeNull();
  expect(intermediateRecommendationsBox.y).toBeGreaterThanOrEqual(intermediateStageBox.y + intermediateStageBox.height);

  await page.setViewportSize({ width: 1440, height: 900 });
  const compactInfo = page.locator(".public-product-quick-view .pv-info-panel--compact");
  await expect(quickViewDialog).toHaveCSS("border-top-width", "2px");
  await expect(page.locator(".public-product-quick-view__header")).toHaveCSS("border-bottom-width", "0px");
  await expect(page.locator(".public-product-quick-view__close")).toHaveCSS("border-top-width", "0px");
  await expect(compactInfo).toHaveCSS("position", "static");
  await expect(quickRail).toHaveCSS("overflow-y", "auto");
  await expect(page.locator(".public-product-quick-view .pv-recommendation-panel--catalog")).toHaveCSS("overflow-y", "visible");
  await expect(page.locator(".public-product-quick-view .pv-recommendation-panel--catalog")).toHaveCSS("border-left-width", "0px");
  await expect(page.locator(".public-product-quick-view .pv-recommendation-panel--catalog")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await expect(page.locator(".public-product-quick-view .pv-recommendation-card")).toHaveCSS("border-top-left-radius", "6px");
  await expect(page.locator(".public-product-quick-view .pv-recommendation-panel--catalog h2")).toHaveCSS("color", "rgb(23, 32, 51)");
  const [headerBox, recommendationHeadingBox] = await Promise.all([
    page.locator(".public-product-quick-view__header").boundingBox(),
    page.locator(".public-product-quick-view .pv-recommendation-panel__heading").boundingBox(),
  ]);
  expect(headerBox).not.toBeNull();
  expect(recommendationHeadingBox).not.toBeNull();
  expect(recommendationHeadingBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height);
  const [desktopControlsBox, desktopQuickRailBox, desktopRecommendationsBox, desktopDialogBox] = await Promise.all([
    controls.boundingBox(),
    quickRail.boundingBox(),
    page.locator(".public-product-quick-view .pv-recommendation-panel--catalog").boundingBox(),
    quickViewDialog.boundingBox(),
  ]);
  expect(desktopControlsBox).not.toBeNull();
  expect(desktopQuickRailBox).not.toBeNull();
  expect(desktopRecommendationsBox).not.toBeNull();
  expect(desktopDialogBox).not.toBeNull();
  const desktopViewerStageBox = await page.locator(".public-product-quick-view__viewer-stage").boundingBox();
  expect(desktopViewerStageBox).not.toBeNull();
  expect(desktopRecommendationsBox.height).toBeLessThan(desktopViewerStageBox.height);
  expect(desktopRecommendationsBox.x).toBeGreaterThanOrEqual(desktopViewerStageBox.x + desktopViewerStageBox.width + 16);
  expect(desktopQuickRailBox.width).toBeGreaterThanOrEqual(216);
  expect(desktopDialogBox.width).toBeGreaterThan(1410);
  const recommendationMediaBox = await page.locator(".public-product-quick-view .pv-recommendation-card__media").boundingBox();
  expect(recommendationMediaBox).not.toBeNull();
  expect(recommendationMediaBox.height).toBeGreaterThanOrEqual(170);
  expect(recommendationMediaBox.height).toBeLessThanOrEqual(200);

  const stableDialog = await quickViewDialog.elementHandle();
  await page.getByRole("dialog", { name: /Modern Chair/ }).getByRole("button", { name: /Display Table/ }).click();
  await expect(page).toHaveURL(/\/products\?preview=table$/);
  await expect(page.getByRole("dialog", { name: /Display Table/ })).toBeVisible();
  await expect(page.locator(".public-product-quick-view__title")).toContainText("Display Table");
  expect(await stableDialog.evaluate((dialog) => dialog.isConnected)).toBe(true);

  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("dialog", { name: /Modern Chair/ })).toHaveCount(0);
});

test("full quick view preserves search params and closes back to the catalog", async ({ page }) => {
  await page.goto("/products?q=chair");
  await page.locator(".public-products-card").filter({ hasText: "Modern Chair" }).locator(".public-products-card__link").click();
  await expect(page).toHaveURL(/\/products\?q=chair&preview=chair$/);
  await expect(page.locator(".public-product-quick-view .public-product-viewer--quick-view-full")).toBeVisible({ timeout: 30_000 });

  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/products\?q=chair$/);
  await expect(page.getByRole("dialog", { name: /Modern Chair/ })).toHaveCount(0);
});

test("direct quick preview URLs reopen the modal and close back to the catalog query", async ({ page }) => {
  await page.goto("/products?q=chair&preview=chair");
  await expect(page.getByRole("dialog", { name: /Modern Chair/ })).toBeVisible();
  await expect(page.locator(".public-product-quick-view .public-product-viewer--quick-view-full")).toBeVisible({ timeout: 30_000 });

  await page.getByRole("dialog", { name: /Modern Chair/ }).getByRole("button").click();
  await expect(page).toHaveURL(/\/products\?q=chair$/);
  await expect(page.getByRole("dialog", { name: /Modern Chair/ })).toHaveCount(0);
});

test("quick preview model-load errors provide a retry action", async ({
  page,
  expectConsoleError,
  expectPageError,
}) => {
  expectConsoleError("Failed to load resource: the server responded with a status of 404 (Not Found)");
  expectPageError(
    `Could not load ${BACKEND}/storage/models/product.glb: `
      + `fetch for "${BACKEND}/storage/models/product.glb" responded with 404: Not Found`,
  );
  let modelAttempts = 0;
  await page.route("**/storage/models/**", (route) => {
    modelAttempts += 1;
    if (modelAttempts === 1) return route.fulfill({ status: 404, body: "missing model" });
    return route.continue();
  });

  await page.goto("/products?preview=chair");
  const dialog = page.getByRole("dialog", { name: /Modern Chair/ });
  const retry = dialog.getByRole("button", { name: "Thử lại" });
  await expect(retry).toBeVisible({ timeout: 30_000 });

  await retry.click();
  await expect.poll(() => modelAttempts, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.locator(".public-product-quick-view .public-product-viewer--quick-view-full")).toBeVisible({ timeout: 30_000 });
});

test("product detail remains available and leads into the full 3D viewer", async ({ page }) => {
  await page.goto("/products/chair");
  await expect(page).toHaveTitle("Modern Chair | Showroom 3D");
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
  await expect(page.getByText("Demo showroom product")).toBeVisible();
  await expect(page.locator(".pd-media .pv-gallery")).toBeVisible();
  await expect(page.locator(".pd-media .pv-gallery img")).toHaveAttribute("src", /images\/chair-gallery\.png/);
  await expect(page.locator(".public-product-viewer")).toHaveCount(0);

  await page.getByRole("link", { name: "Xem trong không gian 3D" }).click();
  await expect(page).toHaveURL(/\/products\/chair\/view$/);
  await expect(page).toHaveTitle("Xem 3D: Modern Chair | Showroom 3D");
  await expect(page.locator(".public-product-viewer")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".public-product-viewer .pv-info-heading")).toContainText("Demo showroom product");
  await expect(page.locator(".public-product-viewer .pv-gallery")).toBeVisible();
  await expect(page.locator(".public-product-viewer .pv-gallery-frame img")).toHaveAttribute("src", /images\/chair-gallery\.png/);
});

test("legacy showroom URL redirects to product detail without losing configuration query params", async ({ page }) => {
  await page.goto("/?product=chair&color=black&material=matte&environment=dusk");

  await expect(page).toHaveURL(/\/products\/chair\?color=black&material=matte&environment=dusk$/);
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
});

test("legacy singular /showroom/:id URL redirects to /products/:id preserving query params", async ({ page }) => {
  await page.goto("/showroom/chair?color=black&material=matte&environment=dusk");

  await expect(page).toHaveURL(/\/products\/chair\?color=black&material=matte&environment=dusk$/);
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
});

test("public routes show an error state when the public API is unavailable", async ({
  page,
  expectConsoleError,
}) => {
  expectConsoleError("Failed to load resource: net::ERR_FAILED");
  let attempts = 0;
  await page.route("**/api/products?*", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    attempts += 1;
    if (attempts <= 2) return route.abort();
    return route.continue();
  });
  await page.goto("/products");

  await expect(page.getByRole("alert")).toContainText("Không thể tải sản phẩm");
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.locator(".public-products-card")).toHaveCount(2);
});

test("product catalog search requests server-side results and reflects in the URL", async ({ page }) => {
  const productRequests = [];
  page.on("request", (request) => {
    if (/\/api\/products(\?|$)/.test(request.url())) productRequests.push(request.url());
  });

  await page.goto("/products");
  await expect(page.locator(".public-catalog-card")).toHaveCount(2);
  const requestsAfterLoad = productRequests.length;

  await page.getByLabel("Tìm sản phẩm").fill("chair");
  await expect(page).toHaveURL(/\?q=chair$/);
  await expect(page.locator(".public-catalog-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
  await expect.poll(() => productRequests.length).toBe(requestsAfterLoad + 1);
  expect(new URL(productRequests.at(-1)).searchParams.get("q")).toBe("chair");

  await page.getByLabel("Tìm sản phẩm").fill("no-such-product-xyz");
  await expect(page.locator(".public-catalog-card")).toHaveCount(0);
  await expect(page.getByText("Không có sản phẩm nào khớp với tìm kiếm của bạn.")).toBeVisible();

  await page.goto("/products?q=chair");
  await expect(page.locator(".public-catalog-card")).toHaveCount(1);
  await expect(page.getByLabel("Tìm sản phẩm")).toHaveValue("chair");
});

test("showroom catalog uses compact cards with separate detail and enter links", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  const showrooms = [
        {
          id: "showroom-studio",
          slug: "studio-loft",
          name: "Studio Loft",
          description: "A flexible open studio for presenting furniture and decor collections.",
          status: "PUBLISHED",
          spaceType: "INFINITE_STUDIO",
          thumbnailUrl: "/images/studio-thumb.png",
          publishedAt: "2025-02-01T00:00:00.000Z",
          placementCount: 2,
        },
        {
          id: "showroom-room",
          slug: "bounded-room",
          name: "Bounded Room",
          description: "A compact room scene for reviewing product scale and placement.",
          status: "PUBLISHED",
          spaceType: "BOUNDED_ROOM",
          publishedAt: "2025-01-01T00:00:00.000Z",
          placementCount: 1,
        },
      ];
  await page.route("**/api/showrooms?*", (route) => fulfillShowroomCatalog(route, showrooms));

  await page.goto("/showrooms");

  await expect(page.getByRole("heading", { name: "Explore showrooms" })).toBeVisible();
  await expect(page.locator(".public-showrooms-card")).toHaveCount(2);
  await expect(page.getByText("2 showrooms available")).toBeVisible();

  const studioCard = page.locator(".public-showrooms-card").filter({ hasText: "Studio Loft" });
  await expect(studioCard.locator(".public-showrooms-card__media img")).toHaveAttribute("src", "/images/studio-thumb.png");
  await expect(studioCard.getByRole("link", { name: /View details/ })).toHaveAttribute("href", "/showrooms/studio-loft");
  await expect(studioCard.getByRole("link", { name: /Enter showroom/ })).toHaveAttribute("href", "/showrooms/studio-loft/enter");

  await page.getByLabel("Sort showrooms").selectOption("name-asc");
  await expect(page).toHaveURL(/\/showrooms\?sort=name-asc$/);
  await expect(page.locator(".public-showrooms-card").first()).toContainText("Bounded Room");

  await page.getByLabel("Search showrooms").fill("studio");
  await expect(page).toHaveURL(/\/showrooms\?sort=name-asc&q=studio$/);
  await expect(page.locator(".public-showrooms-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Studio Loft" })).toBeVisible();

  await page.getByLabel("Search showrooms").fill("");
  await expect(page).toHaveURL(/\/showrooms\?sort=name-asc$/);
  await page.getByLabel("Filter by space type").selectOption("BOUNDED_ROOM");
  await expect(page).toHaveURL(/\/showrooms\?sort=name-asc&type=BOUNDED_ROOM$/);
  await expect(page.locator(".public-showrooms-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Bounded Room" })).toBeVisible();
});

test("showroom catalog load-more keeps URL state", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  const showrooms = Array.from({ length: 13 }, (_, index) => ({
        id: `showroom-${index + 1}`,
        slug: `showroom-${index + 1}`,
        name: `Showroom ${String(index + 1).padStart(2, "0")}`,
        description: "Catalog showroom",
        status: "PUBLISHED",
        spaceType: "INFINITE_STUDIO",
        publishedAt: `2025-01-${String(index + 1).padStart(2, "0")}T00:00:00.000Z`,
        placementCount: 0,
      }));
  await page.route("**/api/showrooms?*", (route) => fulfillShowroomCatalog(route, showrooms));

  await page.goto("/showrooms?sort=name-asc");
  await expect(page.locator(".public-showrooms-card")).toHaveCount(12);
  await page.getByRole("button", { name: "Load 1 more" }).click();
  await expect(page).toHaveURL(/\/showrooms\?sort=name-asc&page=2$/);
  await expect(page.locator(".public-showrooms-card")).toHaveCount(13);
});

test("showroom detail uses thumbnail hero and keeps enter CTA", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  await page.route("**/api/showrooms/studio-loft", (route) => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      id: "showroom-studio",
      slug: "studio-loft",
      name: "Studio Loft",
      description: "A flexible open studio for presenting furniture and decor collections.",
      status: "PUBLISHED",
      spaceType: "INFINITE_STUDIO",
      thumbnailUrl: "/images/studio-thumb.png",
      gallery: [
        {
          id: "gallery-1",
          assetId: "image-1",
          url: "/images/studio-gallery-1.png",
          title: "Reception angle",
          description: "Wide view of the showroom entrance.",
          altText: "Studio showroom reception angle",
          sortOrder: 0,
        },
      ],
      placements: [
        { id: "placement-1", linkedProduct: { id: "chair", name: "Modern Chair" } },
        { id: "placement-2" },
      ],
    }),
  }));

  await page.goto("/showrooms/studio-loft");

  await expect(page.getByRole("heading", { name: "Studio Loft" })).toBeVisible();
  await expect(page.locator(".sd-hero img")).toHaveAttribute("src", "/images/studio-thumb.png");
  await expect(page.getByRole("heading", { name: "Gallery" })).toBeVisible();
  await expect(page.locator(".sd-gallery img")).toHaveAttribute("src", "/images/studio-gallery-1.png");
  await expect(page.locator(".sd-gallery img")).toHaveAttribute("alt", "Studio showroom reception angle");
  await expect(page.getByText("Linked products")).toBeVisible();
  await expect(page.getByRole("link", { name: /Enter showroom/ })).toHaveAttribute("href", "/showrooms/studio-loft/enter");
});

test("product cards show editorial copy without fabricated engagement metrics", async ({ page }) => {
  await page.goto("/products");

  const chairCard = page.locator(".public-products-card").filter({ hasText: "Modern Chair" });
  await expect(chairCard).not.toContainText("Xem sản phẩm");
  await expect(chairCard).not.toContainText("24k");
  await expect(chairCard).not.toContainText("0.8k");
  await expect(chairCard.locator(".public-products-card__body")).toContainText("Demo showroom product");
  await expect(chairCard.locator(".public-products-card__detail-link")).toBeVisible();
});

test("switching language updates public UI chrome without changing the URL or touching product content", async ({ page }) => {
  await page.goto("/products");
  await expect(page.getByRole("heading", { name: "Khám phá sản phẩm của chúng tôi" })).toBeVisible();

  await page.getByTestId("language-switcher").getByRole("button", { name: "EN" }).click();

  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("heading", { name: "Explore our products" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Products", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Explore our products" })).toBeVisible();
});
