import { expect, test } from "./clean-browser.js";
import process from "node:process";
import { assertNoSeriousA11yViolations } from "./a11y.js";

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
  await expect(page.getByRole("heading", { name: "Một món đồ, nhiều điều để khám phá." })).toBeVisible();
  await expect(page.locator(".public-landing-product-card")).toHaveCount(2);
  expect(moduleRequests.some((url) => url.includes("/src/ShowroomBootstrap.jsx"))).toBe(false);
  expect(moduleRequests.some((url) => url.includes("/src/admin/"))).toBe(false);

  await page.getByRole("banner").getByRole("link", { name: "Sản phẩm", exact: true }).click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("heading", { name: "Khám phá sản phẩm của chúng tôi" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Sản phẩm", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByLabel("Đường dẫn điều hướng")).toContainText("Trang chủ");
  await expect(page.locator(".public-catalog-card")).toHaveCount(2);
});

test("landing page shows both CTAs, a showrooms rail, and hero search", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("link", { name: "Xem từng sản phẩm" })).toHaveAttribute("href", "/products");
  await expect(page.locator(".public-landing-actions").getByRole("link", { name: "Khám phá các không gian" })).toHaveAttribute("href", "/showrooms");
  await expect(page.getByRole("heading", { name: "Một món đồ, nhiều điều để khám phá." })).toBeVisible();

  await page.getByLabel("Tìm trong các trải nghiệm").fill("chair");
  await page.getByRole("button", { name: "Tìm cảm hứng", exact: true }).click();
  await expect(page).toHaveURL(/\/products\?q=chair$/);
  await expect(page.locator(".public-catalog-card")).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();
});

test("landing layout adapts to mobile and disables decorative transitions for reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 720 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");

  await expect(page.locator(".public-landing-hero__visual")).toBeVisible();
  await expect(page.locator(".public-landing-product-card")).toHaveCount(2);
  await expect(page.locator(".public-landing-journey-step")).toHaveCount(3);
  const transitionSeconds = await page.locator(".public-landing-hero__visual img")
    .evaluate((image) => Number.parseFloat(getComputedStyle(image).transitionDuration));
  expect(transitionSeconds).toBeLessThanOrEqual(0.001);
});

test("landing editorial sections reveal on scroll with aligned product frames and a full footer", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  const productsSection = page.locator(".public-landing-products");
  await expect(productsSection).toHaveClass(/public-landing-reveal/);
  await productsSection.scrollIntoViewIfNeeded();
  await expect(productsSection).toHaveClass(/is-revealed/);

  const productFrames = page.locator(".public-landing-product-card > a");
  const [firstFrame, lastFrame] = await Promise.all([
    productFrames.first().boundingBox(),
    productFrames.last().boundingBox(),
  ]);
  expect(firstFrame).not.toBeNull();
  expect(lastFrame).not.toBeNull();
  expect(Math.abs((firstFrame.height / firstFrame.width) - (lastFrame.height / lastFrame.width))).toBeLessThan(0.01);

  const discovery = page.locator(".public-landing-discovery");
  await discovery.scrollIntoViewIfNeeded();
  await expect(discovery).toHaveClass(/is-revealed/);
  await expect(discovery.locator(".public-landing-discovery__list a")).toHaveCount(3);
  await expect(discovery.getByRole("link", { name: /Xem sản phẩm/ })).toHaveAttribute("href", "/products");
  await expect(discovery.getByRole("link", { name: /Xem showroom/ })).toHaveAttribute("href", "/showrooms");
  await expect(discovery.getByRole("link", { name: /Xem hành trình/ })).toHaveAttribute("href", "/#landing-journey");

  const footer = page.locator(".public-footer");
  await footer.scrollIntoViewIfNeeded();
  await expect(footer.getByRole("navigation", { name: "Điều hướng chân trang" })).toBeVisible();
  await expect(footer.getByRole("link", { name: "Xem các không gian" })).toHaveAttribute("href", "/showrooms");
});

test("landing hero cycles through a complete image set without visitor input", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const nativeSetInterval = window.setInterval;
    window.setInterval = (callback, delay, ...args) => nativeSetInterval(callback, Math.min(Number(delay) || 0, 100), ...args);
  });
  await page.goto("/");

  const indicators = page.locator(".public-landing-hero__carousel-indicators button");
  await expect(indicators).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Không gian trước" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Không gian tiếp theo" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Tạm dừng carousel" })).toHaveCount(1);
  const initialIndex = await indicators.evaluateAll((buttons) => buttons.findIndex((button) => button.getAttribute("aria-current") === "true"));
  const visual = page.locator(".public-landing-hero__visual");
  const before = await visual.boundingBox();
  const seenIndices = new Set([initialIndex]);
  await expect.poll(async () => {
    seenIndices.add(await indicators.evaluateAll((buttons) => buttons.findIndex((button) => button.getAttribute("aria-current") === "true")));
    return seenIndices.size;
  }, { intervals: [50], timeout: 5000 }).toBe(3);
  const after = await visual.boundingBox();
  expect(after?.height).toBe(before?.height);
});

test("catalog product cards open a full 3D experience inside the quick-view modal", async ({ page }) => {
  // This single flow exercises a real software-rendered Three.js canvas across
  // desktop, phone and intermediate layouts, then loads a second model. Its
  // acceptance scope is intentionally broader than the normal smoke budget.
  test.setTimeout(240_000);
  const configRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/config")) configRequests.push(request.url());
  });

  await page.goto("/products");
  await page.locator(".public-products-card").filter({ hasText: "Modern Chair" }).locator(".public-products-card__link").click();
  await expect(page).toHaveURL(/\/products\?preview=chair$/);
  await expect(page.getByRole("dialog", { name: /Modern Chair/ })).toBeVisible();
  await expect(page.locator(".public-product-quick-view .public-product-viewer--quick-view-full")).toBeVisible({ timeout: 30_000 });
  expect(configRequests.some((url) => url.endsWith("/api/products/chair/config"))).toBe(true);

  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole("dialog", { name: /Modern Chair/ })).toHaveCount(0);
});

test("quick preview preserves search params and can enter the full 3D viewer", async ({
  page,
  expectConsoleError,
}) => {
  await page.goto("/products?q=chair");
  await page.locator(".public-products-card").filter({ hasText: "Modern Chair" }).locator(".public-products-card__link").click();
  await expect(page).toHaveURL(/\/products\?q=chair&preview=chair$/);

  await page.getByRole("dialog", { name: /Modern Chair/ }).getByRole("link", { name: "Mở trong trình xem đầy đủ" }).click();
  await expect(page).toHaveURL(/\/products\/chair\/view$/);
  await expect(page.locator(".public-product-viewer")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".public-product-viewer .pv-info-heading")).toContainText("Demo showroom product");

  // Returning with the browser's Back button should retain the known public
  // card while the catalog request is retried. This is intentionally an
  // aborted request rather than a mocked response: it covers the transition
  // where a real background reload is interrupted after the full viewer.
  let returnCatalogRequestObserved = false;
  expectConsoleError("Failed to load resource: net::ERR_FAILED");
  await page.route("**/api/products?*", async (route) => {
    returnCatalogRequestObserved = true;
    await route.abort();
  });
  await page.goBack();
  await expect(page).toHaveURL(/\/products\?q=chair&preview=chair$/);
  await expect(page.getByRole("dialog", { name: /Modern Chair/ })).toBeVisible();
  await expect(page.locator(".public-products-card").filter({ hasText: "Modern Chair" })).toHaveCount(1);
  expect(returnCatalogRequestObserved).toBe(true);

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
  await expect(dialog.getByRole("alert")).toBeVisible({ timeout: 30_000 });

  await dialog.getByRole("alert").getByRole("button", { name: "Thử lại" }).click();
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

test("showroom catalog emphasizes 3D entry while retaining gallery context and resettable filters", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  const showrooms = [
        {
          id: "showroom-studio",
          slug: "studio-loft",
          name: "Studio Loft",
          description: "A flexible open studio for presenting furniture and decor collections.",
          status: "PUBLISHED",
          spaceType: "INFINITE_STUDIO",
          thumbnailUrl: "/images/landing/showroom-fallback-v1.webp",
          gallery: [
            { id: "studio-gallery-1", url: "/images/landing/journey-space-v1.webp", altText: "Studio seating" },
            { id: "studio-gallery-2", url: "/images/landing/hero-showroom-fallback-v2.webp", altText: "Studio detail" },
          ],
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
  await expect(studioCard.locator(".public-showrooms-card__media > img")).toHaveAttribute("src", "/images/landing/showroom-fallback-v1.webp");
  await expect(studioCard.locator(".public-showrooms-card__gallery img")).toHaveCount(2);
  await expect(studioCard.getByRole("link", { name: /View details/ })).toHaveAttribute("href", "/showrooms/studio-loft");
  await expect(studioCard.getByRole("link", { name: /Explore 3D showroom/ })).toHaveAttribute("href", "/showrooms/studio-loft/enter");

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

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/showrooms\?sort=name-asc$/);
  await expect(page.locator(".public-showrooms-card")).toHaveCount(2);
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

test("showroom catalog keeps filters and 3D entry usable on a narrow viewport", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  await page.route("**/api/showrooms?*", (route) => fulfillShowroomCatalog(route, [{
    id: "showroom-mobile",
    slug: "mobile-studio",
    name: "Mobile Studio",
    description: "A compact studio experience.",
    spaceType: "INFINITE_STUDIO",
    thumbnailUrl: "/images/landing/showroom-fallback-v1.webp",
    gallery: [{ id: "missing-gallery-image", url: "/images/missing-showroom-gallery.webp", altText: "" }],
    placementCount: 2,
  }]));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/showrooms?type=INFINITE_STUDIO");

  await expect(page.getByRole("button", { name: "Clear filters" })).toBeVisible();
  await expect(page.locator(".public-showrooms-card").first().getByRole("link", { name: "Explore 3D showroom" })).toBeVisible();
  await expect(page.locator(".public-showrooms-card__gallery")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await assertNoSeriousA11yViolations(page);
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
  await expect(chairCard.locator(".public-products-card__link")).toHaveAccessibleName("Xem nhanh 3D cho Modern Chair");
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
  await expect(page.getByRole("banner").getByRole("link", { name: "Products", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Modern Chair" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Explore our products" })).toBeVisible();
});
