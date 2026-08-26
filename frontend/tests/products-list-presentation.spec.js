import { expect, test } from "./clean-browser.js";
import { assertNoSeriousA11yViolations } from "./a11y.js";

async function openProducts(page, expectConsoleError) {
  expectConsoleError("Failed to load resource: the server responded with a status of 401 (Unauthorized)");
  expectConsoleError("Failed to load resource: the server responded with a status of 401 (Unauthorized)");
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  await page.goto("/admin/products");
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-login-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

async function openFiltersAndMeasure(page, filtersSelector) {
  await page.getByRole("button", { name: "Filters" }).click();
  await expect.poll(async () => page.locator(filtersSelector).evaluate((element) => Math.round(element.getBoundingClientRect().height)))
    .toBeGreaterThanOrEqual(50);
  return page.evaluate((filters) => {
    const filtersRect = document.querySelector(filters)?.getBoundingClientRect();
    return { filtersHeight: filtersRect?.height };
  }, filtersSelector);
}

test("catalog routes keep the shared toolbar and table origin stable while navigating", async ({ page, expectConsoleError }) => {
  await page.setViewportSize({ width: 1664, height: 940 });
  await openProducts(page, expectConsoleError);
  await expect(page.locator(".admin-products-table")).toBeVisible();

  const productGeometry = await page.evaluate(() => {
    const toolbar = document.querySelector(".admin-list-toolbar")?.getBoundingClientRect();
    const table = document.querySelector(".admin-products-table")?.getBoundingClientRect();
    return { toolbarHeight: toolbar?.height, tableTop: table?.top };
  });

  const productFiltersGeometry = await openFiltersAndMeasure(
    page,
    ".admin-products-filters",
  );

  await page.getByRole("button", { name: "Showrooms", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/showrooms$/);
  await expect(page.locator(".admin-showrooms-table")).toBeVisible();

  const showroomGeometry = await page.evaluate(() => {
    const toolbar = document.querySelector(".admin-list-toolbar")?.getBoundingClientRect();
    const table = document.querySelector(".admin-showrooms-table")?.getBoundingClientRect();
    return { toolbarHeight: toolbar?.height, tableTop: table?.top };
  });

  const showroomFiltersGeometry = await openFiltersAndMeasure(
    page,
    ".admin-showrooms-filters",
  );

  expect(Math.abs((productGeometry.toolbarHeight ?? 0) - (showroomGeometry.toolbarHeight ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((productGeometry.tableTop ?? 0) - (showroomGeometry.tableTop ?? 0))).toBeLessThanOrEqual(1);
  expect(Math.abs((productFiltersGeometry.filtersHeight ?? 0) - (showroomFiltersGeometry.filtersHeight ?? 0))).toBeLessThanOrEqual(1);
});

test("Products list remains compact and labelled across supported languages and themes", async ({ page, expectConsoleError }) => {
  await page.setViewportSize({ width: 1664, height: 940 });
  await openProducts(page, expectConsoleError);

  const variants = [
    { language: "EN", searchLabel: "Search products by name or ID", publicColumn: "Public view", productColumn: "Product", editor: "3D editor" },
    { language: "VI", searchLabel: "Tìm sản phẩm theo tên hoặc ID", publicColumn: "Xem công khai", productColumn: "Sản phẩm", editor: "Sửa 3D" },
  ];

  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => window.localStorage.setItem("showroom.adminTheme", value), theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-admin-theme", theme);

    for (const variant of variants) {
      await page.getByTestId("language-switcher").getByRole("button", { name: variant.language }).click();
      await expect(page.getByRole("searchbox", { name: variant.searchLabel })).toBeVisible();
      await expect(page.locator(".admin-list-toolbar")).toBeVisible();
      await expect(page.getByRole("columnheader", { name: variant.publicColumn })).toHaveCount(0);

      const row = page.locator("tr", { hasText: "Modern Chair" });
      await expect(row).toBeVisible();
      await expect(row.getByRole("button", { name: /Open visual editor|Mở trình chỉnh sửa trực quan/ })).toContainText(variant.editor);

      const layout = await page.evaluate(() => {
        const toolbar = document.querySelector(".admin-list-toolbar");
        const footer = document.querySelector(".admin-products-footer");
        const main = document.querySelector(".admin-main");
        const workspace = document.querySelector(".admin-products-workspace");
        const list = document.querySelector(".admin-products-list");
        const toolbarPagination = toolbar?.querySelector(".admin-list-toolbar__pagination");
        const toolbarPagerButton = toolbarPagination?.querySelector(".admin-assets-button--icon");
        const table = document.querySelector(".admin-products-table");
        const identityHeader = table?.querySelector("thead th:first-child");
        const identitySort = identityHeader?.querySelector(".admin-table-sort");
        const sortableHeaders = [...(table?.querySelectorAll("thead .admin-table-sort") ?? [])];
        const preview = document.querySelector(".admin-products-table .admin-assets-preview");
        const search = toolbar?.querySelector(".admin-assets-toolbar__search");
        const headerLabels = [...(table?.querySelectorAll(
          "thead .admin-products-table__header-label, thead .admin-table-sort__label",
        ) ?? [])];
        return {
          toolbarOverflow: (toolbar?.scrollWidth ?? 0) - (toolbar?.clientWidth ?? 0),
          toolbarHeight: Math.round(toolbar?.getBoundingClientRect().height ?? 0),
          toolbarTableGap: Math.round((identityHeader?.getBoundingClientRect().top ?? 0) - (toolbar?.getBoundingClientRect().bottom ?? 0)),
          toolbarPagerCount: toolbar?.querySelectorAll(".admin-audit-pager").length ?? 0,
          footerCount: footer ? 1 : 0,
          mainHeight: Math.round(main?.getBoundingClientRect().height ?? 0),
          listHeight: Math.round(list?.getBoundingClientRect().height ?? 0),
          workspaceHeight: Math.round(workspace?.getBoundingClientRect().height ?? 0),
          toolbarPagerButtonHeight: Math.round(toolbarPagerButton?.getBoundingClientRect().height ?? 0),
          toolbarChildClasses: [...(toolbar?.children ?? [])].map((element) => element.className),
          headerHeights: [...(table?.querySelectorAll("thead th") ?? [])].map((header) => Math.round(header.getBoundingClientRect().height)),
          sortableHeaderCoverage: sortableHeaders.map((button) => {
            const header = button.closest("th");
            return button.getBoundingClientRect().width / (header?.getBoundingClientRect().width ?? 1);
          }),
          identityHeaderFits: Boolean(
            identityHeader
              && identitySort
              && identitySort.scrollWidth <= identityHeader.clientWidth,
          ),
          identityColumnRatio: (identityHeader?.getBoundingClientRect().width ?? 0) / (table?.getBoundingClientRect().width ?? 1),
          visibleTechnicalIdCount: table?.querySelectorAll(".admin-products-id").length ?? 0,
          previewHeight: Math.round(preview?.getBoundingClientRect().height ?? 0),
          headerCount: table?.querySelectorAll("thead th").length ?? 0,
          searchWidth: Math.round(search?.getBoundingClientRect().width ?? 0),
          toolbarWidth: Math.round(toolbar?.getBoundingClientRect().width ?? 1),
          modelReferenceCount: table?.querySelectorAll(".admin-products-model-reference").length ?? 0,
          updatedAtCount: table?.querySelectorAll(".admin-products-updated-at").length ?? 0,
          headerFontSizes: headerLabels.map((label) => getComputedStyle(label).fontSize),
          headerFontWeights: headerLabels.map((label) => getComputedStyle(label).fontWeight),
          headerLineHeights: headerLabels.map((label) => getComputedStyle(label).lineHeight),
          headerTextTransforms: headerLabels.map((label) => getComputedStyle(label).textTransform),
          headerTitleCenterOffsets: headerLabels.map((label) => {
            const header = label.closest("th")?.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(label);
            const title = range.getBoundingClientRect();
            return header ? Math.abs((title.left + title.right - header.left - header.right) / 2) : Number.POSITIVE_INFINITY;
          }),
        };
      });
      expect(layout.toolbarOverflow).toBeLessThanOrEqual(1);
      expect(layout.toolbarHeight).toBeLessThanOrEqual(56);
      expect(layout.toolbarTableGap).toBeLessThanOrEqual(1);
      expect(layout.toolbarPagerCount).toBe(1);
      expect(layout.footerCount).toBe(0);
      expect(layout.toolbarPagerButtonHeight).toBeGreaterThanOrEqual(28);
      expect(layout.toolbarPagerButtonHeight).toBeLessThanOrEqual(31);
      expect(layout.toolbarChildClasses).toEqual([
        "admin-assets-toolbar__search",
        "admin-assets-button admin-list-toolbar__filter-toggle",
        "admin-list-catalog-context",
        "admin-list-toolbar__pagination",
        "admin-assets-actions",
      ]);
      expect(Math.max(...layout.headerHeights) - Math.min(...layout.headerHeights)).toBeLessThanOrEqual(1);
      expect(Math.min(...layout.sortableHeaderCoverage)).toBeGreaterThanOrEqual(0.95);
      await expect(page.getByRole("columnheader", { name: variant.productColumn })).toBeVisible();
      expect(layout.identityHeaderFits).toBe(true);
      expect(layout.identityColumnRatio).toBeGreaterThanOrEqual(0.4);
      expect(layout.identityColumnRatio).toBeLessThanOrEqual(0.43);
      expect(layout.visibleTechnicalIdCount).toBe(0);
      expect(layout.headerCount).toBe(5);
      expect(layout.searchWidth).toBeLessThanOrEqual(724);
      expect(layout.searchWidth).toBeLessThan(layout.toolbarWidth * 0.55);
      expect(layout.modelReferenceCount).toBeGreaterThan(0);
      expect(layout.updatedAtCount).toBeGreaterThan(0);
      expect(new Set(layout.headerFontSizes).size).toBe(1);
      expect(new Set(layout.headerFontWeights).size).toBe(1);
      expect(new Set(layout.headerLineHeights).size).toBe(1);
      expect(new Set(layout.headerTextTransforms)).toEqual(new Set(["uppercase"]));
      expect(Math.max(...layout.headerTitleCenterOffsets)).toBeLessThanOrEqual(1.5);
      // Geometry is affected by display scaling in the test runner. The CSS
      // unit is checked separately; this guards the rendered compact size.
      expect(layout.previewHeight).toBeLessThanOrEqual(56);
      const filterToggle = page.locator(".admin-list-toolbar__filter-toggle");
      await expect(filterToggle).toHaveAttribute("aria-expanded", "false");
      await expect(page.locator(".admin-products-filters")).toHaveCount(0);
      await filterToggle.click();
      await expect(page.locator(".admin-products-filters")).toBeVisible();
      await expect(page.locator(".admin-products-filters select")).toHaveCount(1);
      const filterHeight = await page.locator(".admin-products-filters").evaluate((element) => element.getBoundingClientRect().height);
      expect(filterHeight).toBeLessThanOrEqual(64);
      await filterToggle.click();
      await expect(filterToggle).toHaveAttribute("aria-expanded", "false");
      await assertNoSeriousA11yViolations(page);
    }
  }
});

test("Products can narrow the server-paged list to records missing preview images", async ({ page, expectConsoleError }) => {
  await openProducts(page, expectConsoleError);

  const quickFilter = page.getByRole("button", { name: "Show products missing previews" });
  await expect(quickFilter).toBeVisible();
  await quickFilter.click();

  await expect(page).toHaveURL(/missingPreview=true/);
  await expect(quickFilter).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Missing preview images")).toBeChecked();
});

test("Products keeps the current table visible while a sort request is pending", async ({ page, expectConsoleError }) => {
  await openProducts(page, expectConsoleError);

  const section = page.locator(".admin-products-list");
  const table = page.locator(".admin-products-table");
  const chairRow = page.locator("tr", { hasText: "Modern Chair" });
  const search = page.getByRole("searchbox", { name: "Search products by name or ID" });
  await expect(table).toBeVisible();
  await expect(chairRow).toBeVisible();
  const searchWidthBeforeSort = await search.evaluate((input) => input.closest("label")?.getBoundingClientRect().width ?? 0);

  let releaseSortRequest;
  const sortRequestStarted = new Promise((resolve) => {
    releaseSortRequest = resolve;
  });
  let holdSortRequest;
  const sortRequestHeld = new Promise((resolve) => {
    holdSortRequest = resolve;
  });
  await page.route("**/api/admin/products**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.searchParams.get("sort") === "name") {
      releaseSortRequest();
      await sortRequestHeld;
    }
    await route.fallback();
  });

  const nameSortButton = page.getByRole("columnheader", { name: "Product" }).getByRole("button");
  await nameSortButton.click();
  await sortRequestStarted;

  try {
    await expect(nameSortButton).toBeFocused();
    const searchWidthWhileRefreshing = await search.evaluate((input) => input.closest("label")?.getBoundingClientRect().width ?? 0);
    expect(Math.abs(searchWidthWhileRefreshing - searchWidthBeforeSort)).toBeLessThanOrEqual(1);
    const sortGeometry = await nameSortButton.evaluate((button) => {
      const header = button.closest("th");
      return {
        buttonWidth: button.getBoundingClientRect().width,
        headerWidth: header?.getBoundingClientRect().width ?? 0,
      };
    });
    expect(sortGeometry.buttonWidth).toBeGreaterThanOrEqual(sortGeometry.headerWidth * 0.95);
    await expect(section).toHaveAttribute("aria-busy", "true");
    await expect(table).toBeVisible();
    await expect(chairRow).toBeVisible();
    await expect(page.locator(".admin-list-loading")).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveText("Updating products…");
  } finally {
    holdSortRequest();
  }
  await expect(section).not.toHaveAttribute("aria-busy", "true");
});

test("Products keeps a newly selected filter while a pending search is debounced", async ({ page, expectConsoleError }) => {
  await openProducts(page, expectConsoleError);

  await page.getByRole("searchbox", { name: "Search products by name or ID" }).fill("Modern");
  await page.getByLabel("Status").selectOption("DRAFT");

  await expect(page).toHaveURL(/\/admin\/products\?(?=.*status=DRAFT)(?=.*q=Modern)/);
});

test("Products retries a failed list request from the error state", async ({ page, expectConsoleError, expectCoreApiFailure }) => {
  await openProducts(page, expectConsoleError);
  expectConsoleError("Failed to load resource: the server responded with a status of 503 (Service Unavailable)");
  expectCoreApiFailure({ method: "GET", pathname: "/api/admin/products", status: 503 });

  let shouldFail = true;
  await page.route("**/api/admin/products**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/admin/products" && url.searchParams.get("status") === "PUBLISHED" && shouldFail) {
      shouldFail = false;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ message: "Products are temporarily unavailable" }),
      });
      return;
    }
    await route.fallback();
  });

  await page.getByLabel("Status").selectOption("PUBLISHED");
  await expect(page.getByRole("alert")).toContainText("Products are temporarily unavailable");
  const errorLayout = await page.evaluate(() => {
    const list = document.querySelector(".admin-products-list")?.getBoundingClientRect();
    const notice = document.querySelector(".admin-products-list-error")?.getBoundingClientRect();
    const workspace = document.querySelector(".admin-products-workspace")?.getBoundingClientRect();
    return {
      noticeHeight: notice?.height ?? 0,
      workspaceStartsAfterNotice: Boolean(notice && workspace && workspace.top >= notice.bottom),
      workspaceFitsList: Boolean(list && workspace && workspace.bottom <= list.bottom + 1),
    };
  });
  expect(errorLayout.noticeHeight).toBeLessThanOrEqual(120);
  expect(errorLayout.workspaceStartsAfterNotice).toBe(true);
  expect(errorLayout.workspaceFitsList).toBe(true);
  await page.getByRole("button", { name: "Retry products" }).click();
  await expect(page.locator("tr", { hasText: "Modern Chair" })).toBeVisible();
});

test("Products keeps a failed draft creation inside its dialog", async ({ page, expectConsoleError, expectCoreApiFailure }) => {
  await openProducts(page, expectConsoleError);
  expectConsoleError("Failed to load resource: the server responded with a status of 503 (Service Unavailable)");
  expectCoreApiFailure({ method: "POST", pathname: "/api/admin/products", status: 503 });

  await page.route("**/api/admin/products", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ message: "Draft creation failed" }),
    });
  });

  await page.getByRole("button", { name: "Create Product Draft" }).click();
  const dialog = page.getByRole("dialog", { name: "Create Product Draft" });
  await dialog.getByLabel("Product name").fill("Failed draft");
  await dialog.getByRole("button", { name: "Create Draft" }).click();

  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("Draft creation failed");
  await expect(page.getByRole("button", { name: "Retry products" })).toHaveCount(0);
});

test("Products hides direct publishing when the list capability denies it", async ({ page, expectConsoleError }) => {
  await page.route("**/api/admin/products**", async (route) => {
    const request = route.request();
    if (request.method() !== "GET" || !new URL(request.url()).searchParams.has("limit")) return route.fallback();
    const response = await route.fetch();
    const payload = await response.json();
    await route.fulfill({
      status: response.status(),
      contentType: "application/json",
      body: JSON.stringify({
        ...payload,
        data: payload.data.map((product) => product.id === "chair"
          ? { ...product, canWrite: true, canPublish: false }
          : product),
      }),
    });
  });

  await openProducts(page, expectConsoleError);
  const row = page.locator("tr", { hasText: "Modern Chair" });
  await row.getByRole("button", { name: "More actions for Modern Chair" }).click();
  await expect(page.getByRole("menuitem", { name: "Publish product", exact: true })).toHaveCount(0);
});

test("Products keeps its workspace frame visible during the initial data load", async ({ page, expectConsoleError }) => {
  let releaseProductsRequest;
  const productsRequestStarted = new Promise((resolve) => {
    releaseProductsRequest = resolve;
  });
  let holdProductsRequest;
  const productsRequestHeld = new Promise((resolve) => {
    holdProductsRequest = resolve;
  });

  await page.route("**/api/admin/products**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname === "/api/admin/products" && url.searchParams.get("limit") === "20") {
      releaseProductsRequest();
      await productsRequestHeld;
    }
    await route.fallback();
  });

  await openProducts(page, expectConsoleError);
  await productsRequestStarted;

  try {
    const section = page.locator(".admin-products-list");
    await expect(section).toHaveAttribute("aria-busy", "true");
    await expect(page.locator(".admin-list-toolbar")).toBeVisible();
    await expect(page.locator(".admin-products-table")).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Product" })).toBeVisible();
    await expect(page.locator(".admin-products-table__loading-row")).toHaveCount(8);
  } finally {
    holdProductsRequest();
  }

  await expect(page.locator("tr", { hasText: "Modern Chair" })).toBeVisible();
});

test("Products switches to persistent visual cards without losing its current results", async ({ page, expectConsoleError }) => {
  await openProducts(page, expectConsoleError);

  await expect(page.locator(".admin-products-table")).toBeVisible();
  await page.getByRole("button", { name: "Card view" }).click();

  const card = page.locator(".admin-list-card", { hasText: "Modern Chair" });
  await expect(page.locator(".admin-products-table")).toHaveCount(0);
  await expect(card).toBeVisible();
  await expect(card.locator(".admin-product-preview-art")).toBeVisible();
  await expect(card).toHaveClass(/admin-list-card--missing-preview/);
  const missingPreviewHeight = await card.locator(".admin-list-card__preview").evaluate((element) => element.getBoundingClientRect().height);
  expect(missingPreviewHeight).toBeLessThanOrEqual(140);
  await expect(card.getByText("Model asset")).toBeVisible();
  await expect(card.getByRole("button", { name: "Open visual editor" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Card view" })).toHaveAttribute("aria-pressed", "true");
  await card.getByRole("button", { name: "More actions for Modern Chair" }).click();
  await page.getByRole("menuitem", { name: "Quick edit" }).click();
  await expect(page.getByRole("dialog", { name: "Quick edit Modern Chair" })).toBeVisible();
  await page.getByRole("dialog", { name: "Quick edit Modern Chair" }).getByRole("button", { name: "Cancel" }).click();
  await assertNoSeriousA11yViolations(page);

  await page.reload();
  await expect(page.locator(".admin-list-card", { hasText: "Modern Chair" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Card view" })).toHaveAttribute("aria-pressed", "true");
});

test("Products edits basic fields in a quick-edit modal", async ({ page, expectConsoleError }) => {
  await openProducts(page, expectConsoleError);
  let quickEditPayload;
  await page.route("**/api/admin/products/*/draft", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    quickEditPayload = route.request().postDataJSON();
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ updatedAt: "2026-08-14T00:00:00.000Z", revision: 2 }),
    });
  });

  const row = page.locator("tr", { hasText: "Modern Chair" });
  await row.getByRole("button", { name: "More actions for Modern Chair" }).click();
  await page.getByRole("menuitem", { name: "Quick edit" }).click();

  const dialog = page.getByRole("dialog", { name: "Quick edit Modern Chair" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Product name")).toHaveValue("Modern Chair");
  await dialog.getByLabel("Product name").fill("Modern Chair Updated");
  await dialog.getByLabel("Description").fill("Updated from the product list.");
  await dialog.getByRole("button", { name: "Save changes" }).click();

  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText("Modern Chair Updated");
  expect(quickEditPayload).toEqual({
    config: { name: "Modern Chair Updated", description: "Updated from the product list." },
    baseRevision: 0,
  });
});
