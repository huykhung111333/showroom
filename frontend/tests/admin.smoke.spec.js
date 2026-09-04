import { expect, test } from "./clean-browser.js";
import { Buffer } from "node:buffer";
import process from "node:process";
import { assertNoSeriousA11yViolations } from "./a11y.js";

const API_BASE_URL = `http://localhost:${process.env.E2E_BACKEND_PORT ?? "4100"}`;

async function openAdmin(page, path, expectConsoleError) {
  // AdminApp intentionally treats /me as the source of truth. Anonymous boots
  // therefore produce two expected 401 resource messages under React StrictMode.
  expectConsoleError?.("Failed to load resource: the server responded with a status of 401 (Unauthorized)");
  expectConsoleError?.("Failed to load resource: the server responded with a status of 401 (Unauthorized)");
  // This suite asserts on hardcoded English text throughout; pin the app to
  // English so it doesn't break now that vi is the i18n default. Dedicated
  // vi-default + language-switch coverage lives in public-routes.smoke.spec.js
  // and showroom-v2-viewer.spec.js instead of rewriting every assertion here.
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  await page.goto(path);
  await page.getByLabel("Username").fill("testadmin");
  await page.locator('input[name="password"]').fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-login-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

test("asset detail exposes bounded preview composition controls and explains the V2 gate", async ({ page, expectConsoleError }) => {
  const headers = { "x-admin-api-key": "test-admin-key" };
  const listed = await page.request.get(`${API_BASE_URL}/api/admin/assets?kind=MODEL&limit=50`, { headers });
  expect(listed.ok()).toBe(true);
  const models = (await listed.json()).data;
  const asset = models.find((item) => item.key === "models/product.glb");
  expect(asset).toBeTruthy();

  await openAdmin(page, `/admin/assets/${encodeURIComponent(asset.id)}/edit`, expectConsoleError);
  await expect(page.getByRole("group", { name: "Preview composition" })).toBeVisible();
  await expect(page.getByLabel("Camera")).toHaveValue("AUTO_BOUNDS");
  await expect(page.getByLabel("Background")).toHaveValue("AUTO_CONTRAST");
  await expect(page.getByText("Composition overrides require Preview Worker V2.")).toBeVisible();

  await page.getByLabel("Background").selectOption("STUDIO_DARK");
  expectConsoleError("Failed to load resource: the server responded with a status of 409 (Conflict)");
  const responsePromise = page.waitForResponse((response) => (
    response.url().endsWith(`/api/admin/assets/${asset.id}/preview/regenerate`)
    && response.request().method() === "POST"
  ));
  await page.getByRole("button", { name: "Regenerate preview" }).last().click();
  const response = await responsePromise;
  expect(response.status()).toBe(409);
  await expect(page.getByText("Preview render profiles require Preview Worker V2")).toBeVisible();
});

async function assertOpsOverviewLayout(page) {
  const layout = await page.evaluate(() => {
    const main = document.querySelector(".admin-main");
    const overview = document.querySelector(".admin-ops");
    const summary = document.querySelector(".admin-ops-summary");
    const tabs = document.querySelector(".admin-ops-tabs");
    const panels = [...document.querySelectorAll(".admin-ops-panel")];
    const mainRect = main?.getBoundingClientRect();
    const overviewRect = overview?.getBoundingClientRect();
    return {
      documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      mainOverflow: (main?.scrollWidth ?? 0) - (main?.clientWidth ?? 0),
      overviewFitsMain: Boolean(mainRect && overviewRect && overviewRect.left >= mainRect.left && overviewRect.right <= mainRect.right + 1),
      summaryColumns: summary ? getComputedStyle(summary).gridTemplateColumns.split(" ").length : 0,
      tabCount: tabs?.querySelectorAll('[role="tab"]').length ?? 0,
      panelsInsideOverview: panels.every((panel) => {
        const rect = panel.getBoundingClientRect();
        return overviewRect && rect.left >= overviewRect.left && rect.right <= overviewRect.right + 1;
      }),
    };
  });

  expect(layout.documentOverflow).toBeLessThanOrEqual(0);
  expect(layout.mainOverflow).toBeLessThanOrEqual(1);
  expect(layout.overviewFitsMain).toBe(true);
  expect(layout.panelsInsideOverview).toBe(true);
  return layout;
}

async function assertIssueGroupLayout(page) {
  const layout = await page.locator(".admin-ops-issue-group").first().evaluate((row) => {
    const severity = row.querySelector(".admin-ops-severity");
    const copy = row.querySelector(".admin-ops-issue-group__copy");
    const meta = row.querySelector(".admin-ops-issue-group__meta");
    const rowRect = row.getBoundingClientRect();
    return {
      display: getComputedStyle(row).display,
      height: rowRect.height,
      severityWidth: severity.getBoundingClientRect().width,
      severityOffset: severity.getBoundingClientRect().left - rowRect.left,
      copyOffset: copy.getBoundingClientRect().left - rowRect.left,
      metaOffset: meta.getBoundingClientRect().left - rowRect.left,
    };
  });

  expect(layout.display).toBe("flex");
  expect(layout.height).toBeLessThanOrEqual(56);
  expect(layout.severityWidth).toBeLessThanOrEqual(144);
  expect(layout.severityOffset).toBeLessThanOrEqual(16);
  expect(layout.copyOffset).toBeGreaterThan(layout.severityOffset);
  expect(layout.metaOffset).toBeGreaterThan(layout.copyOffset);
}

async function assertAttentionHierarchy(page) {
  const hierarchy = await page.locator(".admin-ops-panel--attention").evaluate((panel) => {
    const summary = panel.querySelector(".admin-ops-severity-summary");
    const total = panel.querySelector(".admin-ops-attention-total strong");
    const critical = panel.querySelector(".admin-ops-severity-summary__item--critical strong");
    const criticalCard = panel.querySelector(".admin-ops-severity-summary__item--critical");
    const warningCard = panel.querySelector(".admin-ops-severity-summary__item--warning");
    const distribution = panel.querySelector(".admin-ops-issue-distribution__bar");
    return {
      hasCriticalQueue: Boolean(critical),
      totalFontSize: Number.parseFloat(getComputedStyle(total).fontSize),
      criticalFontSize: Number.parseFloat(getComputedStyle(critical).fontSize),
      summaryDisplay: getComputedStyle(summary).display,
      summaryWidth: summary.getBoundingClientRect().width,
      criticalWidth: criticalCard.getBoundingClientRect().width,
      warningWidth: warningCard.getBoundingClientRect().width,
      distributionHeight: distribution.getBoundingClientRect().height,
    };
  });

  expect(hierarchy.hasCriticalQueue).toBe(true);
  expect(hierarchy.totalFontSize).toBeGreaterThan(hierarchy.criticalFontSize);
  expect(hierarchy.summaryDisplay).toBe("flex");
  expect(hierarchy.criticalWidth).toBeLessThan(hierarchy.summaryWidth / 2);
  expect(hierarchy.warningWidth).toBeLessThan(hierarchy.summaryWidth / 2);
  expect(hierarchy.distributionHeight).toBeLessThanOrEqual(8);
}

async function assertOpsHeaderRail(page) {
  const rail = await page.locator(".admin-ops-header__meta").evaluate((metadata) => {
    const status = metadata.querySelector(".admin-ops-system-status");
    const updated = metadata.querySelector(".admin-ops-header__updated");
    const statusRect = status.getBoundingClientRect();
    const updatedRect = updated.getBoundingClientRect();
    return {
      display: getComputedStyle(metadata).display,
      sameRow: Math.abs((statusRect.top + statusRect.height / 2) - (updatedRect.top + updatedRect.height / 2)) <= 2,
      height: metadata.getBoundingClientRect().height,
    };
  });

  expect(rail.display).toBe("flex");
  expect(rail.sameRow).toBe(true);
  expect(rail.height).toBeLessThanOrEqual(44);
}

async function assertAdminShellHeaderAlignment(page) {
  const alignment = await page.evaluate(() => {
    const sidebarBrand = document.querySelector(".admin-sidebar-brand");
    const topbar = document.querySelector(".admin-topbar");
    const brandRect = sidebarBrand?.getBoundingClientRect();
    const topbarRect = topbar?.getBoundingClientRect();

    return {
      bottomDelta: Math.abs((brandRect?.bottom ?? 0) - (topbarRect?.bottom ?? 0)),
      heightDelta: Math.abs((brandRect?.height ?? 0) - (topbarRect?.height ?? 0)),
    };
  });

  expect(alignment.bottomDelta).toBeLessThanOrEqual(1);
  expect(alignment.heightDelta).toBeLessThanOrEqual(1);
}

test("admin login recovers from a stale session cookie and reload restores the new session", async ({
  context,
  expectConsoleError,
  page,
}) => {
  await context.addCookies([{
    name: "showroom_session",
    value: "expired-session",
    url: API_BASE_URL,
  }]);
  const authRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/admin/auth/")) authRequests.push(request);
  });

  await openAdmin(page, "/admin", expectConsoleError);

  const csrfIndex = authRequests.findIndex((request) => request.url().endsWith("/api/admin/auth/csrf"));
  const loginIndex = authRequests.findIndex((request) => request.url().endsWith("/api/admin/auth/login"));
  expect(csrfIndex).toBeGreaterThanOrEqual(0);
  expect(loginIndex).toBeGreaterThan(csrfIndex);
  expect(authRequests[loginIndex].headers()["x-csrf-token"]).toBeTruthy();

  const sessionCookie = (await context.cookies(API_BASE_URL))
    .find((cookie) => cookie.name === "showroom_session");
  expect(sessionCookie?.value).toBeTruthy();
  expect(sessionCookie?.value).not.toBe("expired-session");

  await page.reload();
  await expect(page.locator(".admin-login-screen")).toBeHidden();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
});

test("admin auth bootstrap explains loading and provides actionable recovery", async ({
  expectConsoleError,
  expectCoreApiFailure,
  page,
}) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("showroom.language", "en");
    window.localStorage.setItem("showroom.adminTheme", "light");
  });

  let releaseAuthProbe;
  const authProbeGate = new Promise((resolve) => { releaseAuthProbe = resolve; });
  await page.route("**/api/admin/auth/me", async (route) => {
    await authProbeGate;
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "SERVICE_UNAVAILABLE" }),
    });
  });

  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Opening the Admin workspace" })).toBeVisible();
  await expect(page.locator(".admin-list-loading")).toHaveCount(0);
  await expect(page.locator(".admin-auth-state")).toHaveAttribute("aria-busy", "true");
  await assertNoSeriousA11yViolations(page);

  expectCoreApiFailure({ method: "GET", pathname: "/api/admin/auth/me", status: 503 });
  expectCoreApiFailure({ method: "GET", pathname: "/api/admin/auth/me", status: 503 });
  expectConsoleError("Failed to load resource: the server responded with a status of 503 (Service Unavailable)");
  expectConsoleError("Failed to load resource: the server responded with a status of 503 (Service Unavailable)");
  releaseAuthProbe();

  await expect(page.getByRole("heading", { name: "Unable to verify your session" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry connection" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to sign in" })).toBeVisible();
  const authLayout = await page.evaluate(() => {
    const card = document.querySelector(".admin-auth-state")?.getBoundingClientRect();
    const heading = document.querySelector(".admin-auth-state h1")?.getBoundingClientRect();
    const description = document.querySelector(".admin-auth-state__description")?.getBoundingClientRect();
    return {
      cardFits: Boolean(card && card.left >= 0 && card.right <= innerWidth && card.top >= 0 && card.bottom <= innerHeight),
      copyDoesNotOverlap: Boolean(heading && description && heading.bottom <= description.top),
      documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  });
  expect(authLayout).toEqual({ cardFits: true, copyDoesNotOverlap: true, documentOverflow: 0 });

  expectCoreApiFailure({ method: "GET", pathname: "/api/admin/auth/me", status: 503 });
  expectConsoleError("Failed to load resource: the server responded with a status of 503 (Service Unavailable)");
  await page.getByRole("button", { name: "Retry connection" }).click();
  await expect(page.getByRole("heading", { name: "Opening the Admin workspace" })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByRole("heading", { name: "Opening the Admin workspace" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Unable to verify your session" })).toBeVisible();
  await expect(page.getByText("The latest retry still could not reach the Admin service.")).toBeVisible();

  await page.getByRole("button", { name: "VI" }).click();
  await expect(page.getByRole("heading", { name: "Không thể xác minh phiên đăng nhập" })).toBeVisible();
  await expect(page.getByText("Lần thử gần nhất vẫn chưa kết nối được với dịch vụ quản trị.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Thử kết nối lại" })).toBeVisible();
  await assertNoSeriousA11yViolations(page);

  await page.getByRole("button", { name: "Về màn hình đăng nhập" }).click();
  await expect(page.getByLabel("Tên đăng nhập")).toBeVisible();
});

test("ops overview renders operational summary and shortcut filters", async ({ page, expectConsoleError }, testInfo) => {
  const recentAuditTimestamp = new Date().toISOString();
  const products = [
    { id: "chair", name: "Chair", status: "PUBLISHED", modelAsset: { id: "asset-ready", key: "models/chair.glb", kind: "MODEL", status: "READY" }, updatedAt: "2026-07-01T10:00:00.000Z" },
    { id: "draft-table", name: "Draft Table", status: "DRAFT", modelAsset: { id: "asset-invalid", key: "models/broken.glb", kind: "MODEL", status: "INVALID" }, updatedAt: "2026-06-20T10:00:00.000Z" },
  ];
  const showrooms = [
    {
      id: "studio",
      name: "Studio",
      status: "PUBLISHED",
      draft: { updatedAt: "2026-07-01T10:00:00.000Z", configSnapshot: { placements: [] } },
      publishedConfig: { publishedAt: "2026-06-30T10:00:00.000Z" },
      updatedAt: "2026-07-01T10:00:00.000Z",
    },
  ];
  const assets = [
    {
      id: "asset-invalid",
      key: "models/broken.glb",
      kind: "MODEL",
      status: "INVALID",
      sizeBytes: 12 * 1024 * 1024,
      referencedBy: [{ type: "PRODUCT_MODEL", name: "Draft Table" }],
      validationErrors: ["Broken GLB"],
      updatedAt: "2026-07-01T10:00:00.000Z",
    },
    {
      id: "asset-ready",
      key: "models/chair.glb",
      kind: "MODEL",
      status: "READY",
      previewImage: { publicUrl: "https://assets.example/chair.png" },
      referencedBy: [],
      updatedAt: "2026-07-01T10:00:00.000Z",
    },
    {
      id: "asset-no-preview",
      key: "models/stool.glb",
      kind: "MODEL",
      status: "READY",
      previewImage: null,
      previewStatus: null,
      referencedBy: [],
      updatedAt: "2026-07-01T10:00:00.000Z",
    },
  ];

  await page.route("**/api/admin/products**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const url = new URL(route.request().url());
    const status = url.searchParams.get("status");
    const filtered = status ? products.filter((product) => product.status === status) : products;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ data: filtered, total: filtered.length, limit: 100, offset: 0 }),
    });
  });
  await page.route("**/api/admin/showrooms**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const url = new URL(route.request().url());
    const status = url.searchParams.get("status");
    const filtered = status ? showrooms.filter((showroom) => showroom.status === status) : showrooms;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ data: filtered, total: filtered.length, limit: 100, offset: 0 }),
    });
  });
  await page.route("**/api/admin/assets**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    // Distinguish the list GET from the single-asset GET and the two
    // Ops-Overview-only catalog-wide endpoints (status-counts/triage) — a
    // single catch-all body previously fed the list's own array into a
    // single-asset fetch too, corrupting AssetEditorPage's form once a real
    // SPA back-navigation (not a full reload) reached it.
    const segments = new URL(route.request().url()).pathname.split("/").filter(Boolean);
    const sub = segments[segments.indexOf("assets") + 1];
    if (sub === "status-counts") {
      const counts = { ready: 0, pending: 0, invalid: 0, missing: 0 };
      for (const asset of assets) counts[asset.status.toLowerCase()] += 1;
      counts.total = assets.length;
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(counts) });
      return;
    }
    if (sub === "triage") {
      // Mirrors the real /admin/assets/triage buckets over the fixture data
      // instead of stubbing empty buckets — an empty {total: 0} would win
      // over the correct client-computed count via buildAssetHealth's `??`
      // (0 is not nullish), silently zeroing out "missing preview" etc.
      const bucket = (items) => ({ total: items.length, items });
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          missingPreviews: bucket(assets.filter((a) =>
            ["MODEL", "HDR"].includes(a.kind) && a.status === "READY" && !a.previewImage?.publicUrl)),
          failedPreviews: bucket(assets.filter((a) => a.previewStatus === "FAILED" || a.previewError)),
          largeAssets: bucket(assets.filter((a) =>
            (a.kind === "MODEL" && (a.sizeBytes ?? 0) > 10 * 1024 * 1024) ||
            (a.kind === "HDR" && (a.sizeBytes ?? 0) > 8 * 1024 * 1024))),
          invalidOrMissing: bucket(assets.filter((a) => ["INVALID", "MISSING"].includes(a.status))),
          stalePending: bucket([]),
        }),
      });
      return;
    }
    if (sub) {
      const asset = assets.find((a) => a.id === sub) ?? null;
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(asset) });
      return;
    }
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ data: assets, total: assets.length, limit: 100, offset: 0 }),
    });
  });
  await page.route("**/api/admin/audit-events**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        items: [{
          id: "audit-fail",
          action: "product.publish",
          targetType: "Product",
          targetId: "draft-table",
          actor: "testadmin",
          success: false,
          timestamp: recentAuditTimestamp,
        }],
        pagination: { limit: 20, offset: 0, total: 1, nextOffset: null },
      }),
    });
  });
  await page.route("https://assets.example/**", async (route) => {
    await route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    });
  });

  await openAdmin(page, "/admin", expectConsoleError);
  await expect(page.getByRole("heading", { name: "Operations Overview" })).toBeVisible();
  await expect(page.getByText("1 failed event", { exact: true })).toBeVisible();
  const themeSwitcher = page.getByTestId("theme-switcher");
  const languageSwitcher = page.getByTestId("language-switcher");
  const themeCases = [
    { index: 2, theme: "dark" },
    { index: 1, theme: "light" },
  ];
  const languageCases = [
    { code: "EN", heading: "Operations Overview", status: "Critical attention", severity: "Critical", action: "Product published" },
    { code: "VI", heading: "Tổng Quan Vận Hành", status: "Cần xử lý khẩn cấp", severity: "Nghiêm trọng", action: "Đã xuất bản sản phẩm" },
  ];

  await page.setViewportSize({ width: 1280, height: 800 });
  for (const themeCase of themeCases) {
    await themeSwitcher.locator("button").nth(themeCase.index).click();
    await expect(page.locator("html")).toHaveAttribute("data-admin-theme", themeCase.theme);
    for (const languageCase of languageCases) {
      const before = await page.locator(".admin-ops-tabs-shell").boundingBox();
      await languageSwitcher.getByRole("button", { name: languageCase.code }).click();
      await page.getByRole("tab", { name: /Attention|Cần xử lý/ }).click();
      await expect(page.getByRole("heading", { name: languageCase.heading })).toBeVisible();
      await expect(page.getByText(languageCase.status, { exact: true })).toBeVisible();
      await assertAdminShellHeaderAlignment(page);
      await assertOpsHeaderRail(page);
      await assertIssueGroupLayout(page);
      await assertAttentionHierarchy(page);
      await expect(page.getByText(languageCase.severity, { exact: true }).first()).toBeVisible();
      await page.getByRole("tab", { name: /Activity|Hoạt động/ }).click();
      await expect(page.getByText(languageCase.action, { exact: true })).toBeVisible();
      await page.getByRole("tab", { name: /Attention|Cần xử lý/ }).click();
      const after = await page.locator(".admin-ops-tabs-shell").boundingBox();
      expect(after?.x).toBeCloseTo(before?.x ?? 0, 0);
      expect(after?.width).toBeCloseTo(before?.width ?? 0, 0);
      await assertOpsOverviewLayout(page);
      await assertNoSeriousA11yViolations(page);
      if (process.env.CAPTURE_OPS_QA === "1") {
        await page.screenshot({
          path: testInfo.outputPath(`ops-${themeCase.theme}-${languageCase.code.toLowerCase()}.png`),
          fullPage: true,
        });
        const main = page.locator(".admin-main");
        await main.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
        await page.screenshot({ path: testInfo.outputPath(`ops-${themeCase.theme}-${languageCase.code.toLowerCase()}-lower.png`) });
        await main.evaluate((element) => element.scrollTo({ top: 0 }));
      }
    }
  }

  await languageSwitcher.getByRole("button", { name: "EN" }).click();
  for (const viewport of [
    { width: 1024, height: 768, summaryColumns: 2 },
    { width: 1280, height: 800, summaryColumns: 4 },
    { width: 1440, height: 900, summaryColumns: 4 },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await expect(page.locator(".admin-desktop-gate")).toBeHidden();
    const layout = await assertOpsOverviewLayout(page);
    expect(layout.summaryColumns).toBe(viewport.summaryColumns);
    expect(layout.tabCount).toBe(4);
  }

  await expect(page.getByRole("button", { name: /Asset issues/ })).toContainText("1");
  await page.getByRole("button", { name: /Asset issues/ }).click();
  await expect(page).toHaveURL(/\/admin\/assets\?status=INVALID/);

  // Every triage row must be actionable: a "missing preview" issue links
  // straight to that one asset (there is no bulk server-side filter for it
  // — Phase 4b dropped the `image` filter — so the summary count next to
  // it in Asset Health is plain text, not a dead link).
  await page.goBack();
  await expect(page).toHaveURL(/\/admin(?:\?view=attention)?$/);
  await page.getByRole("button", { name: /Show 1 more groups/ }).click();
  const missingPreviewRow = page.getByRole("button", { name: /Missing preview image/ });
  await expect(missingPreviewRow).toBeVisible();
  await missingPreviewRow.click();
  await expect(page).toHaveURL(/\/admin\/assets\/asset-no-preview\/edit/);

  await page.goBack();
  await expect(page).toHaveURL(/\/admin(?:\?view=attention)?$/);
  await page.getByRole("tab", { name: /Assets/ }).click();
  await expect(page).toHaveURL(/\/admin\?view=assets/);
  await expect(page.getByText("1 missing preview")).toBeVisible();
  await expect(page.getByText("1 missing preview")).not.toHaveRole("button");

  // A Publish Readiness row links into its own pre-filtered list too.
  await page.getByRole("button", { name: /Product drafts/i }).click();
  await expect(page).toHaveURL(/\/admin\/products\?status=DRAFT/);
});

test("ops overview presents empty, loading, refreshing, and partial-data states", async ({ page, expectConsoleError, expectCoreApiFailure }) => {
  let delayProductsMs = 250;
  let failProducts = false;
  const emptyCounts = { total: 0, draft: 0, published: 0, archived: 0, unlisted: 0 };
  const emptyBucket = { total: 0, items: [] };

  await page.route("**/api/admin/products**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/status-counts")) {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(emptyCounts) });
      return;
    }
    if (delayProductsMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayProductsMs));
      delayProductsMs = 0;
    }
    if (failProducts) {
      await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Unavailable" }) });
      return;
    }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ data: [], total: 0, limit: 100, offset: 0 }) });
  });
  await page.route("**/api/admin/showrooms**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const pathname = new URL(route.request().url()).pathname;
    const body = pathname.endsWith("/status-counts")
      ? emptyCounts
      : { data: [], total: 0, limit: 100, offset: 0 };
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.route("**/api/admin/assets**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/status-counts")) {
      await route.fulfill({ contentType: "application/json", body: JSON.stringify({ total: 0, ready: 0, pending: 0, invalid: 0, missing: 0 }) });
      return;
    }
    if (pathname.endsWith("/triage")) {
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          missingPreviews: emptyBucket,
          failedPreviews: emptyBucket,
          largeAssets: emptyBucket,
          invalidOrMissing: emptyBucket,
          stalePending: emptyBucket,
        }),
      });
      return;
    }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify({ data: [], total: 0, limit: 100, offset: 0 }) });
  });
  await page.route("**/api/admin/audit-events**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ items: [], pagination: { limit: 20, offset: 0, total: 0, nextOffset: null } }),
    });
  });
  await openAdmin(page, "/admin", expectConsoleError);
  await expect(page.locator(".admin-ops-summary-card--skeleton")).toHaveCount(4);
  await expect(page.getByText("Systems ready", { exact: true })).toBeVisible();
  await expect(page.getByText("No publish or asset blockers found in the loaded data.")).toBeVisible();
  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(page.getByText("No audit events loaded.")).toBeVisible();

  await page.getByTestId("language-switcher").getByRole("button", { name: "VI" }).click();
  failProducts = true;
  delayProductsMs = 300;
  expectCoreApiFailure({ method: "GET", pathname: "/api/admin/products", status: 503 });
  expectConsoleError("Failed to load resource: the server responded with a status of 503 (Service Unavailable)");
  await page.getByRole("button", { name: "Làm mới" }).click();
  await expect(page.getByRole("button", { name: "Đang làm mới" })).toBeDisabled();
  await expect(page.getByText("Dữ liệu chưa đầy đủ", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Products" })).toBeVisible();
  await assertOpsOverviewLayout(page);
  await assertNoSeriousA11yViolations(page);
});

test("structured product editors render and protect references and JSON state", async ({ page, expectConsoleError }) => {
  await openAdmin(page, "/admin/products/chair/edit", expectConsoleError);
  await expect(page.getByRole("heading", { name: "Edit Product: chair" })).toBeVisible();
  await expect(page).toHaveTitle(/^Edit: .+ \| Showroom Admin$/);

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
  await expect(page.getByRole("alert").filter({ hasText: "Default color must reference" })).toBeVisible();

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

test("environment admin catalog matches asset admin patterns", async ({ page, expectConsoleError }) => {
  const readyHdr = {
    id: "asset-hdr-ready",
    key: "environments/studio.hdr",
    kind: "HDR",
    status: "READY",
    mimeType: "image/vnd.radiance",
    metadata: { name: "Studio HDR" },
    publicUrl: "https://assets.example/environments/studio.hdr",
    previewImage: { publicUrl: "https://assets.example/images/studio-preview.png" },
    referencedBy: [],
  };
  const pendingHdr = {
    ...readyHdr,
    id: "asset-hdr-pending",
    key: "environments/pending.hdr",
    status: "PENDING",
    previewImage: null,
  };
  const modelAsset = {
    ...readyHdr,
    id: "asset-model",
    key: "models/product.glb",
    kind: "MODEL",
    status: "READY",
    previewImage: null,
  };
  const environments = [
    {
      id: "studio",
      name: "Studio",
      hdrUrl: "environments/studio.hdr",
      status: "PUBLIC",
      hdrPublicUrl: readyHdr.publicUrl,
      hdrReady: true,
      warnings: [],
      hdrAssetId: readyHdr.id,
      hdrAsset: readyHdr,
      ambientIntensity: 0.8,
      directionalIntensity: 1.2,
      environmentIntensity: 1,
      backgroundBlurriness: 0.35,
      isDefault: true,
    },
    {
      id: "legacy-warning",
      name: "Legacy Warning",
      hdrUrl: "environments/legacy.hdr",
      status: "DRAFT",
      hdrPublicUrl: null,
      hdrReady: false,
      warnings: ["HDR_ASSET_NOT_LINKED"],
      hdrAssetId: null,
      hdrAsset: null,
      ambientIntensity: 0.6,
      directionalIntensity: 1,
      environmentIntensity: 0.8,
      backgroundBlurriness: 0.2,
      isDefault: false,
    },
  ];
  let savedEnvironment = null;

  await page.route("**/api/admin/assets**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    // The HDR picker now filters kind/status server-side (RemoteSearchSelect
    // queries the real endpoint's contract) instead of fetching everything
    // and filtering client-side, so this mock must actually honor those
    // query params or the picker would show PENDING/MODEL assets it shouldn't.
    const url = new URL(route.request().url());
    const kind = url.searchParams.get("kind");
    const status = url.searchParams.get("status");
    const data = [readyHdr, pendingHdr, modelAsset].filter((asset) =>
      (!kind || asset.kind === kind) && (!status || asset.status === status));
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ data, total: data.length, limit: 50, offset: 0 }),
    });
  });
  await page.route("**/api/admin/environments**", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    let data = environments.map((environment) => (
      savedEnvironment && environment.id === savedEnvironment.id ? savedEnvironment : environment
    ));
    const q = (new URL(route.request().url()).searchParams.get("q") ?? "").toLowerCase();
    if (q) {
      data = data.filter((e) =>
        e.name.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q) ||
        (e.hdrUrl ?? "").toLowerCase().includes(q));
    }
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ data, total: data.length, limit: 20, offset: 0 }),
    });
  });
  await page.route("**/api/admin/environments/studio", async (route) => {
    if (route.request().method() === "PATCH") {
      const payload = JSON.parse(route.request().postData() ?? "{}");
      savedEnvironment = {
        ...environments[0],
        ...payload,
        hdrAssetId: readyHdr.id,
        hdrAsset: readyHdr,
        hdrReady: true,
        hdrPublicUrl: readyHdr.publicUrl,
        warnings: [],
      };
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(savedEnvironment) });
      return;
    }
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(savedEnvironment ?? environments[0]) });
  });
  await page.route("**/api/admin/environments/legacy-warning", async (route) => {
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(environments[1]) });
  });
  await page.route("https://assets.example/**", async (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith(".png")) {
      await route.fulfill({
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      });
      return;
    }
    await route.fulfill({ status: 204 });
  });

  await openAdmin(page, "/admin/environments", expectConsoleError);
  const table = page.locator(".admin-environments-table");
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(table.locator("tbody tr", { hasText: "Studio" }).locator("img")).toHaveCount(1);
  await expect(table.locator("tbody tr", { hasText: "Legacy Warning" })).toContainText("Unlinked");

  // Archive is a secondary row action behind the overflow menu — only "Edit
  // environment" is the row's one directly visible CTA (Phase 4 rebuild).
  const studioRow = table.locator("tbody tr", { hasText: "Studio" });
  await studioRow.getByRole("button", { name: "More actions" }).click();
  await expect(page.getByRole("menuitem", { name: /default environment cannot be archived/i })).toBeDisabled();
  await page.keyboard.press("Escape");

  await page.getByPlaceholder("Search by name, ID, or HDR key...").fill("legacy");
  await expect(table.locator("tbody tr")).toHaveCount(1, { timeout: 15_000 });
  await expect(table.locator("tbody tr")).toContainText("Legacy Warning");
  await page.getByPlaceholder("Search by name, ID, or HDR key...").fill("");
  await expect(table.locator("tbody tr")).toHaveCount(2, { timeout: 15_000 });

  await studioRow.getByRole("button", { name: "Edit environment" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Environment" });
  await expect(dialog).toBeVisible();
  const hdrSelect = dialog.getByRole("combobox").first();
  await expect(hdrSelect).toContainText("environments/studio.hdr");
  await expect(hdrSelect).not.toContainText("environments/pending.hdr");
  await expect(hdrSelect).not.toContainText("models/product.glb");
  await dialog.getByLabel("Name").fill("Studio Updated");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Environment saved.")).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/environments$/);
  await assertNoSeriousA11yViolations(page);
});

test("admin displays backend request IDs", async ({ page, expectConsoleError }) => {
  expectConsoleError("Failed to load resource: the server responded with a status of 400 (Bad Request)");
  await page.route("**/api/admin/environments/studio", async (route) => {
    await route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ message: "Backend validation failed", requestId: "request-e2e-123" }),
    });
  });
  await openAdmin(page, "/admin/environments?edit=studio", expectConsoleError);
  await expect(page.getByText(/Request ID:/).locator("..")).toContainText("request-e2e-123");
});

test("audit log is authenticated, read-only, and supports filters and pagination", async ({ page, expectConsoleError }) => {
  await page.route("**/api/admin/audit-events**", (route) => {
    expect(route.request().method()).toBe("GET");
    // Auth is now the httpOnly session cookie rather than a Bearer header.
    expect(route.request().headers()["cookie"] ?? "").toContain("showroom_session");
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
        requestId: "request-audit-1-7fd56eb5-2fd9-498a-b733-4b5bc55f5e37",
        metadata: { resultStatus: "PUBLISHED" },
        timestamp: "2026-06-13T12:00:00.000Z",
      }],
        pagination: { limit: 25, offset, total: 30, nextOffset: offset === 0 ? 25 : null },
      }),
    });
  });
  await openAdmin(page, "/admin/audit-events", expectConsoleError);
  await expect(page.getByRole("heading", { name: "Audit Log" })).toBeVisible();
  const auditRow = page.getByRole("row", { name: /product.publish/ });
  await expect(auditRow).toContainText("request-audit-1");
  const requestBounds = await auditRow.locator(".admin-audit-request").boundingBox();
  const metadataBounds = await auditRow.locator(".admin-audit-metadata").boundingBox();
  expect(requestBounds.x + requestBounds.width).toBeLessThanOrEqual(metadataBounds.x);
  await page.getByRole("button", { name: "View metadata" }).click();
  const metadataDialog = page.getByRole("dialog", { name: "Audit metadata" });
  await expect(metadataDialog).toContainText("product.publish");
  await expect(metadataDialog).toContainText("request-audit-1");
  await expect(metadataDialog).toContainText("PUBLISHED");
  await metadataDialog.getByRole("button", { name: "Close" }).click();
  await expect(metadataDialog).toHaveCount(0);
  await page.getByLabel("Result").selectOption("true");
  await expect(page).toHaveURL(/success=true/);
  await page.getByRole("button", { name: "Next audit page" }).click();
  await expect(page).toHaveURL(/offset=25/);
  await assertNoSeriousA11yViolations(page);
});

test("organization admin: create, search by URL, sort, and disable/enable", async ({ page, expectConsoleError }) => {
  const suffix = Date.now();
  const nameA = `Zeta Org ${suffix}`;
  const nameB = `Alpha Org ${suffix}`;

  await openAdmin(page, "/admin/organizations", expectConsoleError);
  await expect(page.getByRole("button", { name: "Create organization" }).first()).toBeVisible();

  for (const name of [nameA, nameB]) {
    await page.getByRole("button", { name: "Create organization" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Organization name").fill(name);
    await dialog.getByRole("button", { name: "Create organization" }).click();
    await expect(dialog).toHaveCount(0);
  }

  // Search is debounced and reflected in the URL, matching every other rebuilt list.
  await page.getByPlaceholder("Organization name").fill(String(suffix));
  await expect(page).toHaveURL(new RegExp(`q=${suffix}`));
  await expect(page.getByRole("row", { name: nameA })).toBeVisible();
  await expect(page.getByRole("row", { name: nameB })).toBeVisible();

  // Sort by name ascending: Alpha before Zeta.
  await page.getByRole("button", { name: "Organization name" }).click();
  await expect(page).toHaveURL(/sort=name&order=asc/);
  const rows = page.locator("tbody tr");
  await expect(rows.first()).toContainText(nameB);

  const rowA = page.locator("tr", { hasText: nameA });
  await rowA.getByRole("button", { name: "Disable" }).click();
  await expect(page.getByRole("dialog")).toContainText("Disable organization");
  await page.getByRole("dialog").getByRole("button", { name: "Disable" }).click();
  await expect(rowA).toContainText("Disabled");

  await rowA.getByRole("button", { name: "Enable" }).click();
  await expect(rowA).toContainText("Active");

  await page.goto("/admin/organizations");
  await expect(page.getByPlaceholder("Organization name")).toHaveValue("");
  await assertNoSeriousA11yViolations(page);
});

test("account navigation keeps the sticky toolbar fixed while the next list loads", async ({ page, expectConsoleError }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  const organizations = Array.from({ length: 20 }, (_, index) => ({
    id: `layout-org-${index}`,
    name: `Layout Organization ${index}`,
    slug: `layout-organization-${index}`,
    status: "ACTIVE",
  }));
  const users = Array.from({ length: 60 }, (_, index) => ({
    id: `layout-user-${index}`,
    email: `layout-user-${index}@example.com`,
    displayName: `Layout User ${index}`,
    status: "ACTIVE",
    organization: null,
    organizationRole: null,
    systemRoles: [],
  }));
  let releaseUsers;
  let usersRequestCount = 0;
  const usersCanLoad = new Promise((resolve) => { releaseUsers = resolve; });

  await page.route("**/api/admin/organizations**", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({ data: organizations, total: organizations.length, limit: 20, offset: 0 }),
  }));
  await page.route("**/api/admin/users**", async (route) => {
    usersRequestCount += 1;
    await usersCanLoad;
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ data: users, total: users.length, limit: 20, offset: 0 }),
    });
  });

  await openAdmin(page, "/admin/organizations", expectConsoleError);
  await expect(page.locator(".admin-organizations-table tbody tr")).toHaveCount(20);
  await expect.poll(() => usersRequestCount).toBeGreaterThan(0);
  const preloadedUsersRequestCount = usersRequestCount;
  await page.getByRole("button", { name: "Users", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect.poll(() => usersRequestCount).toBe(preloadedUsersRequestCount);

  const toolbar = page.locator(".admin-account-route-panel:not([hidden]) .admin-assets-topbar");
  const main = page.locator(".admin-main");
  await expect(toolbar).toBeVisible();
  const loadingY = (await toolbar.boundingBox()).y;
  const loadingHeight = await main.evaluate((element) => element.scrollHeight);
  releaseUsers();
  await expect(page.locator(".admin-users-table tbody tr")).toHaveCount(60);
  const loadedY = (await toolbar.boundingBox()).y;
  const loadedHeight = await main.evaluate((element) => element.scrollHeight);

  expect(Math.abs(loadedY - loadingY)).toBeLessThan(1);
  expect(Math.abs(loadedHeight - loadingHeight)).toBeLessThan(80);

  const scrollLayout = await page.evaluate(() => {
    const adminMain = document.querySelector(".admin-main");
    const tableWrapper = document.querySelector(".admin-account-route-panel:not([hidden]) .admin-table-wrapper");
    return {
      documentHeight: document.documentElement.scrollHeight,
      viewportHeight: document.documentElement.clientHeight,
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      bodyHeight: document.body.scrollHeight,
      bodyViewportHeight: document.body.clientHeight,
      mainOverflowY: adminMain ? getComputedStyle(adminMain).overflowY : null,
      mainScrollbarWidth: adminMain ? getComputedStyle(adminMain).scrollbarWidth : null,
      tableOverflowY: tableWrapper ? getComputedStyle(tableWrapper).overflowY : null,
      tableScrollHeight: tableWrapper?.scrollHeight ?? 0,
      tableClientHeight: tableWrapper?.clientHeight ?? 0,
    };
  });

  expect(scrollLayout.documentHeight).toBe(scrollLayout.viewportHeight);
  expect(scrollLayout.documentWidth).toBe(scrollLayout.viewportWidth);
  expect(scrollLayout.bodyHeight).toBe(scrollLayout.bodyViewportHeight);
  expect(scrollLayout.mainOverflowY).toBe("auto");
  expect(scrollLayout.mainScrollbarWidth).toBe("none");
  expect(scrollLayout.tableOverflowY).toBe("auto");
  expect(scrollLayout.tableScrollHeight).toBeGreaterThan(scrollLayout.tableClientHeight);

  const activeTable = page.locator(".admin-account-route-panel:not([hidden]) .admin-table-wrapper");
  await activeTable.evaluate((element) => { element.scrollTop = 200; });
  await expect.poll(() => activeTable.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

test("user admin: create, edit, and disable/enable via the action menu", async ({ page, expectConsoleError }) => {
  const suffix = Date.now();
  const email = `e2e-user-${suffix}@example.com`;

  await openAdmin(page, "/admin/users", expectConsoleError);
  await expect(page.getByRole("button", { name: "Create user" })).toBeVisible();

  await page.getByRole("button", { name: "Create user" }).click();
  const createDialog = page.getByRole("dialog");
  await createDialog.getByLabel("Email").fill(email);
  await createDialog.getByLabel("Display name").fill("E2E Test User");
  await createDialog.getByLabel("Temporary password").fill("TempPass123!");
  await createDialog.getByRole("button", { name: "Create user" }).click();
  await expect(createDialog).toHaveCount(0);

  const row = page.locator("tr", { hasText: email });
  await expect(row).toBeVisible();
  await expect(row).toContainText("E2E Test User");

  await row.getByRole("button", { name: "Edit" }).click();
  const editDialog = page.getByRole("dialog");
  await editDialog.getByLabel("Display name").fill("E2E Renamed User");
  await editDialog.getByRole("button", { name: "Save" }).click();
  await expect(editDialog).toHaveCount(0);
  await expect(row).toContainText("E2E Renamed User");

  await row.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Disable" }).click();
  await expect(page.getByRole("dialog")).toContainText("Disable user");
  await page.getByRole("dialog").getByRole("button", { name: "Disable" }).click();
  await expect(row).toContainText("Disabled");

  await row.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Enable" }).click();
  await expect(row).toContainText("Active");
  await assertNoSeriousA11yViolations(page);
});

test("showroom admin: list search, sort, and the row action menu", async ({ page, expectConsoleError }) => {
  const suffix = Date.now();
  const nameA = `Zeta Showroom ${suffix}`;
  const nameB = `Alpha Showroom ${suffix}`;
  const headers = { "x-admin-api-key": "test-admin-key" };
  const ids = [];

  try {
    for (const name of [nameA, nameB]) {
      const res = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, { headers, data: { name } });
      expect(res.ok()).toBe(true);
      ids.push((await res.json()).id);
    }

    await openAdmin(page, "/admin/showrooms", expectConsoleError);
    await page.getByPlaceholder("Search by name, slug, or ID...").fill(String(suffix));
    await expect(page).toHaveURL(new RegExp(`q=${suffix}`));
    await expect(page.getByRole("row", { name: nameA })).toBeVisible();
    await expect(page.getByRole("row", { name: nameB })).toBeVisible();

    await page.locator("thead").getByRole("button", { name: "Showroom", exact: true }).click();
    await expect(page).toHaveURL(/sort=name&order=asc/);
    await expect(page.locator("tbody tr").first()).toContainText(nameB);

    const rowA = page.locator("tr", { hasText: nameA });
    await rowA.getByRole("button", { name: "More actions" }).click();
    await expect(page.getByRole("menuitem", { name: "Duplicate showroom" })).toBeVisible();
    await page.keyboard.press("Escape");

    // Regression test for the resolved AppRoot/AdminApp popstate-desync bug:
    // a real browser back/forward must unmount the editor exactly when the URL reverts.
    const listUrl = page.url();
    await rowA.getByRole("button", { name: "Edit showroom" }).click();
    await expect(page).toHaveURL(/\/admin\/showrooms\/.+\/edit/);
    await expect(page.locator(".v2-editor-shell")).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(listUrl);
    await expect(page.locator(".v2-editor-shell")).toHaveCount(0);
    await expect(page.getByRole("row", { name: nameA })).toBeVisible();

    await page.goForward();
    await expect(page.locator(".v2-editor-shell")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(listUrl);

    await assertNoSeriousA11yViolations(page);
  } finally {
    for (const id of ids) {
      await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${id}`, { headers }).catch(() => null);
    }
  }
});

test("asset admin create, validate, edit, list, and delete flow", async ({ page, expectConsoleError }) => {
  const key = `models/e2e-missing-${Date.now()}.glb`;
  await openAdmin(page, "/admin/assets/new", expectConsoleError);
  await page.getByLabel("Storage key").fill(key);
  await page.getByLabel("Kind").selectOption("MODEL");
  await page.getByLabel("Status").selectOption("PENDING");
  await page.getByLabel(/Asset name/).fill("E2E missing model");
  await page.getByLabel(/Description/).fill("Created from asset admin smoke test");
  await page.getByRole("button", { name: "Create Asset" }).click();
  await expect(page).toHaveURL(/\/admin\/assets\/.+\/edit/);
  await expect(page.getByText("Created successfully.")).toBeVisible();

  const editDialog = page.getByRole("dialog", { name: "Edit Asset" });
  await expect(editDialog.getByLabel(/Asset name/)).toHaveValue("E2E missing model");
  await expect(editDialog.getByLabel(/Description/)).toHaveValue("Created from asset admin smoke test");
  await expect(editDialog.getByLabel("Status")).toHaveValue("PENDING");
  await editDialog.getByRole("button", { name: /Validate asset/i }).click();
  await expect(page.getByText("Validation completed.")).toBeVisible();
  await expect(editDialog.getByText("MISSING", { exact: true })).toBeVisible();
  await expect(editDialog.locator(".admin-json-output")).toContainText("FILE_MISSING");
  await editDialog.getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL(/\/admin\/assets$/);

  // The catalog is paginated, so locate the freshly-created asset through
  // the same server-side query an operator would use rather than assuming it
  // remains inside the first 20 rows after other E2E fixtures were created.
  await page.goto(`/admin/assets?q=${encodeURIComponent(key)}`);
  const assetFilename = key.split("/").at(-1);
  await expect(page.getByRole("row", { name: new RegExp(assetFilename) })).toContainText("MISSING");

  const assetRow = page.getByRole("row", { name: new RegExp(assetFilename) });
  // Edit is a secondary row action behind the overflow menu — only "Validate
  // asset" is the row's one directly visible CTA (Phase 4 rebuild).
  await assetRow.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Edit asset" }).click();
  const reopenedDialog = page.getByRole("dialog", { name: "Edit Asset" });
  await expect(reopenedDialog.getByRole("button", { name: /Delete asset/i })).toHaveCount(0);
  await reopenedDialog.getByRole("button", { name: "Close" }).click();
});

test("asset upload shows unsupported local provider message", async ({ page, expectConsoleError }) => {
  await openAdmin(page, "/admin/assets/upload", expectConsoleError);
  await expect(page.getByRole("dialog", { name: "Upload Asset" })).toBeVisible();
  await expect(page.getByText(/Direct upload is not available with the local storage provider/)).toBeVisible();
});

test("asset upload validates files and completes READY with mocked progress", async ({ page, expectConsoleError }) => {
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
  await page.route("**/api/admin/uploads/sessions", (route) => {
    const payload = JSON.parse(route.request().postData() ?? "{}");
    expect(payload.key).toMatch(/^models\/binhhoa-[a-z0-9]{8}\.glb$/);
    expect(payload.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    return route.fulfill({
    status: 201,
    contentType: "application/json",
    body: JSON.stringify({
      uploadId: "4ff985a3-c9d7-4557-8f0f-e6f81638df4d",
      status: "UPLOADING",
      asset: null,
      upload: {
        url: "https://upload.invalid/model",
        method: "PUT",
        headers: { "Content-Type": "model/gltf-binary", "If-None-Match": "*" },
        expiresIn: 900,
      },
    }),
    });
  });
  await page.route("https://upload.invalid/**", (route) => route.fulfill({ status: 200, body: "" }));
  await page.route("**/api/admin/uploads/sessions/4ff985a3-c9d7-4557-8f0f-e6f81638df4d/complete", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      uploadId: "4ff985a3-c9d7-4557-8f0f-e6f81638df4d",
      status: "COMPLETED",
      asset,
      upload: null,
    }),
  }));

  await openAdmin(page, "/admin/assets/upload", expectConsoleError);
  const uploadDialog = page.getByRole("dialog", { name: "Upload Asset" });
  await expect(uploadDialog).toBeVisible();
  await uploadDialog.getByLabel("File").setInputFiles({
    name: "binhhoa.glb",
    mimeType: "model/gltf-binary",
    buffer: Buffer.from("glTF00000000"),
  });
  await expect(uploadDialog.getByLabel(/Storage key/)).toHaveValue(/^models\/binhhoa-[a-z0-9]{8}\.glb$/);
  await uploadDialog.getByRole("button", { name: "Upload Asset" }).click();
  await expect(page.getByRole("dialog", { name: "Upload Asset" })).toBeHidden();
  await expect(page).toHaveURL(/\/admin\/assets\?message=Asset\+uploaded/);
  await expect(page.getByText("Asset uploaded.")).toBeVisible();
});

test("asset upload surfaces INVALID completion and backend request IDs", async ({ page, expectConsoleError }) => {
  expectConsoleError("Failed to load resource: the server responded with a status of 400 (Bad Request)");
  await page.route("**/api/admin/uploads/capabilities", (route) => route.fulfill({
    contentType: "application/json",
    body: JSON.stringify({
      provider: "r2",
      directUpload: true,
      maxBytesByKind: { MODEL: 10, HDR: 10, IMAGE: 10, OTHER: 10 },
      presignedUploadTtlSeconds: 900,
    }),
  }));
  await openAdmin(page, "/admin/assets/upload", expectConsoleError);
  const uploadDialog = page.getByRole("dialog", { name: "Upload Asset" });
  await expect(uploadDialog).toBeVisible();
  await uploadDialog.getByLabel("File").setInputFiles({
    name: "large.glb",
    mimeType: "model/gltf-binary",
    buffer: Buffer.from("glTF-too-large"),
  });
  await expect(uploadDialog.getByRole("alert")).toContainText("configured size limit");

  await page.route("**/api/admin/uploads/sessions", (route) => route.fulfill({
    status: 400,
    contentType: "application/json",
    body: JSON.stringify({ message: "Upload validation failed", requestId: "upload-request-123" }),
  }));
  await uploadDialog.getByLabel("File").setInputFiles({
    name: "small.glb",
    mimeType: "model/gltf-binary",
    buffer: Buffer.from("glTF"),
  });
  await uploadDialog.getByRole("button", { name: "Upload Asset" }).click();
  await expect(uploadDialog.getByRole("alert")).toContainText("upload-request-123");
});

test("asset admin renders upload and edit as modals, supports table filters, image preview, and validate-all progress", async ({ page, expectConsoleError }) => {
  const assets = [
    {
      id: "asset-image",
      key: "images/hero.png",
      kind: "IMAGE",
      status: "READY",
      mimeType: "image/png",
      sizeBytes: 1200,
      metadata: { name: "Hero image" },
      validationErrors: null,
      lastValidatedAt: "2026-06-21T10:00:00.000Z",
      publicUrl: "https://assets.example/hero.png",
      referencedBy: [],
    },
    {
      id: "asset-product-legacy",
      key: "products/example.glb",
      kind: "MODEL",
      status: "READY",
      mimeType: "model/gltf-binary",
      sizeBytes: 1800,
      metadata: { name: "Legacy product asset" },
      validationErrors: null,
      lastValidatedAt: "2026-06-20T10:00:00.000Z",
      publicUrl: "https://assets.example/products/example.glb",
      referencedBy: [],
    },
    {
      id: "asset-model",
      key: "models/chair.glb",
      kind: "MODEL",
      status: "MISSING",
      mimeType: "model/gltf-binary",
      sizeBytes: null,
      metadata: { name: "Chair model" },
      validationErrors: [{ code: "FILE_MISSING", message: "Missing" }],
      lastValidatedAt: null,
      publicUrl: "https://assets.example/chair.glb",
      referencedBy: [{ type: "SHOWROOM_TEMPLATE_MODEL", id: "tpl-1", name: "Chair Template" }],
    },
    {
      id: "asset-hdr",
      key: "environments/studio.hdr",
      kind: "HDR",
      status: "READY",
      mimeType: "image/vnd.radiance",
      sizeBytes: 2400000,
      metadata: { name: "Studio HDR" },
      validationErrors: null,
      lastValidatedAt: "2026-06-19T10:00:00.000Z",
      publicUrl: "https://assets.example/studio.hdr",
      referencedBy: [{ type: "ENVIRONMENT_HDR", id: "studio", name: "Studio" }],
    },
  ];

  // Mocks the server-side filter/sort/search the Phase 4 rebuild now performs
  // (frontend/src/admin/AssetPages.jsx sends kind/status/sizeFilter/validated/
  // q/sort/order/limit/offset — see backend/src/routes/adminAssetRoutes.js).
  await page.route(/\/api\/admin\/assets(?:\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const url = new URL(route.request().url());
    const params = url.searchParams;
    let filtered = assets.slice();
    const kind = params.get("kind");
    if (kind) filtered = filtered.filter((a) => a.kind === kind);
    const status = params.get("status");
    if (status) filtered = filtered.filter((a) => a.status === status);
    const validated = params.get("validated");
    if (validated === "VALIDATED") filtered = filtered.filter((a) => a.lastValidatedAt);
    if (validated === "NEVER") filtered = filtered.filter((a) => !a.lastValidatedAt);
    const q = (params.get("q") ?? "").toLowerCase();
    if (q) {
      filtered = filtered.filter((a) =>
        a.key.toLowerCase().includes(q) ||
        (a.mimeType ?? "").toLowerCase().includes(q) ||
        (a.metadata?.name ?? "").toLowerCase().includes(q));
    }
    const sort = params.get("sort");
    const order = params.get("order") === "asc" ? 1 : -1;
    if (sort === "sizeBytes") {
      filtered.sort((a, b) => order * ((a.sizeBytes ?? -1) - (b.sizeBytes ?? -1)));
    } else if (sort === "key") {
      filtered.sort((a, b) => order * a.key.localeCompare(b.key));
    } else if (sort === "lastValidatedAt") {
      filtered.sort((a, b) => order * (new Date(a.lastValidatedAt ?? 0) - new Date(b.lastValidatedAt ?? 0)));
    }
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ data: filtered, total: filtered.length, limit: 20, offset: 0 }),
    });
  });
  await page.route("**/api/admin/assets/asset-image", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify(assets[0]),
    });
  });
  await page.route("**/api/admin/assets/validate-all", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 350));
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ limit: 50, validated: [] }),
    });
  });
  await page.route("https://assets.example/**", (route) => route.fulfill({
    contentType: "image/png",
    body: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  }));

  await openAdmin(page, "/admin/assets/upload", expectConsoleError);
  await expect(page.getByRole("dialog", { name: "Upload Asset" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL(/\/admin\/assets$/);

  const table = page.locator(".admin-assets-table");
  await expect(table.locator("tbody tr")).toHaveCount(4);
  await expect(page.getByRole("searchbox", { name: "Search assets by name, key, or MIME type" })).toBeVisible();
  await expect(table.getByRole("columnheader", { name: "Preview" })).toHaveCount(1);
  await expect(table.locator("thead th")).toHaveCount(8);

  const toolbar = page.locator(".admin-list-toolbar");
  await toolbar.getByRole("button", { name: "More actions", exact: true }).click();
  const toolbarMenu = page.locator(".admin-list-toolbar .admin-action-menu__popover");
  await expect(toolbarMenu).toBeVisible();
  expect(await toolbarMenu.locator("[role=menuitem]").evaluate((item) => {
    const bounds = item.getBoundingClientRect();
    const element = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    return Boolean(element?.closest(".admin-list-toolbar .admin-action-menu__popover"));
  })).toBe(true);
  await toolbar.getByRole("button", { name: "More actions", exact: true }).click();

  await expect(table.locator("tbody tr", { hasText: "Hero image" }).locator("img")).toHaveCount(1);
  await expect(table.locator("tbody tr", { hasText: "Chair model" }).locator("img")).toHaveCount(0);
  await expect(table.locator("tbody tr", { hasText: "Legacy product asset" })).toBeVisible();
  await expect(table.getByRole("button", { name: "Validate Chair model" })).toBeVisible();

  const rowPresentation = await table.locator("tbody tr", { hasText: "Studio HDR" }).evaluate((row) => ({
    className: row.className,
    height: Math.round(row.getBoundingClientRect().height),
  }));
  expect(rowPresentation.className).toBe("admin-assets-row");
  expect(rowPresentation.height).toBeLessThanOrEqual(72);

  await page.getByPlaceholder("Search by name, key, or MIME type...").fill("Hero");
  await expect(table.locator("tbody tr")).toHaveCount(1, { timeout: 15_000 });
  await expect(table.locator("tbody tr")).toContainText("Hero image");
  await page.getByPlaceholder("Search by name, key, or MIME type...").fill("");
  await expect(table.locator("tbody tr")).toHaveCount(4, { timeout: 15_000 });

  const filters = page.locator(".admin-assets-filters");
  await page.getByRole("button", { name: "Filters" }).click();
  await expect(filters).toBeVisible();
  await filters.getByLabel("Kind").selectOption("IMAGE");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(table.locator("tbody tr")).toContainText("Hero image");
  await filters.getByLabel("Kind").selectOption("");

  await filters.getByLabel("Validated").selectOption("NEVER");
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(table.locator("tbody tr")).toContainText("Chair model");
  await filters.getByLabel("Validated").selectOption("");

  await table.locator("thead .admin-table-sort").first().click();
  await table.locator("thead .admin-table-sort").first().click();
  await expect(table.locator("tbody tr").first()).toContainText("Legacy product asset");

  const validatePromise = page.waitForResponse("**/api/admin/assets/validate-all");
  await page.getByRole("button", { name: "Validate all" }).click();
  await expect(page.getByText("Validating all assets")).toBeVisible();
  await validatePromise;

  await page.goto("/admin/assets/asset-image/edit");
  const editDialog = page.getByRole("dialog", { name: "Edit Asset" });
  await expect(editDialog).toBeVisible();
  await expect(editDialog.locator('input[value="images/hero.png"]')).toBeVisible();
  await editDialog.getByRole("button", { name: "Close" }).click();
  await expect(page).toHaveURL(/\/admin\/assets$/);
  await assertNoSeriousA11yViolations(page);
});

test("product and environment editors offer only correctly typed assets", async ({ page, expectConsoleError }) => {
  const headers = { "x-admin-api-key": "test-admin-key" };
  const envId = `typed-assets-${Date.now()}`;
  const hdrKey = "environments/studio.hdr";
  const createdAsset = await page.request.post(`${API_BASE_URL}/api/admin/assets`, {
    headers,
    data: { key: hdrKey, kind: "HDR" },
  });
  expect(createdAsset.ok()).toBe(true);
  const asset = await createdAsset.json();
  const validatedAsset = await page.request.post(`${API_BASE_URL}/api/admin/assets/${asset.id}/validate`, { headers });
  expect(validatedAsset.ok()).toBe(true);
  const environment = await page.request.post(`${API_BASE_URL}/api/admin/environments`, {
    headers,
    data: {
      id: envId,
      name: "Typed Assets HDR",
      hdrUrl: hdrKey,
      ambientIntensity: 0.6,
      directionalIntensity: 1.1,
      directionalPosition: [4, 6, 3],
    },
  });
  expect(environment.ok()).toBe(true);

  await openAdmin(page, "/admin/products/chair/edit", expectConsoleError);
  try {
    const modelSelect = page.getByLabel("Select MODEL asset");
    await expect(modelSelect.locator("option").first()).toContainText("Enter a key manually");
    await expect(modelSelect.locator("option", { hasText: "models/product.glb" })).toHaveCount(1);
    await expect(modelSelect.locator("option", { hasText: hdrKey })).toHaveCount(0);
    await expect(page.getByText("READY", { exact: true }).first()).toBeVisible();

    await page.getByRole("button", { name: "Environments" }).click();
    await page.locator("tr", { hasText: envId }).getByRole("button", { name: "Edit" }).click();
    const environmentDialog = page.getByRole("dialog", { name: "Edit Environment" });
    const hdrSelect = environmentDialog.getByRole("combobox").first();
    await expect(hdrSelect).toContainText(hdrKey);
    await expect(hdrSelect).not.toContainText("models/product.glb");
  } finally {
    await page.request.delete(`${API_BASE_URL}/api/admin/environments/${envId}`, { headers });
    await page.request.delete(`${API_BASE_URL}/api/admin/assets/${asset.id}`, { headers });
  }
});

test("publish validation explains non-ready model assets", async ({ page, expectConsoleError }) => {
  expectConsoleError("Failed to load resource: the server responded with a status of 400 (Bad Request)");
  const id = `asset-publish-${Date.now()}`;
  const headers = { "x-admin-api-key": "test-admin-key" };
  const create = await page.request.post(`${API_BASE_URL}/api/products/with-config`, {
    headers,
    data: createProductConfig(id, `models/${id}.glb`),
  });
  expect(create.ok()).toBe(true);
  const createdProduct = await create.json();
  try {
    await openAdmin(page, "/admin/products", expectConsoleError);
    const row = page.locator("tr", { hasText: id });
    // Publish is a secondary row action behind the overflow menu — only
    // "Open visual editor" is the row's one directly visible CTA (Phase 4
    // rebuild; see docs/DECISIONS.md).
    await row.getByRole("button", { name: "More actions" }).click();
    await page.getByRole("menuitem", { name: "Publish product" }).click();
    await expect(page.getByRole("alert")).toContainText("currently MISSING");
    await assertNoSeriousA11yViolations(page);
  } finally {
    await page.request.delete(`${API_BASE_URL}/api/products/${id}`, { headers });
    await page.request.delete(`${API_BASE_URL}/api/admin/assets/${createdProduct.modelAsset.id}`, { headers });
  }
});

test("theme switcher persists the chosen theme across reload", async ({ page, expectConsoleError }) => {
  await openAdmin(page, "/admin", expectConsoleError);
  const html = page.locator("html");
  // Default (no stored override) resolves against the OS preference; Playwright's
  // default color-scheme emulation is "light", so the shell should start light.
  await expect(html).toHaveAttribute("data-admin-theme", "light");

  await page.getByTestId("theme-switcher").getByTitle("Dark").click();
  await expect(html).toHaveAttribute("data-admin-theme", "dark");

  await page.reload();
  await expect(html).toHaveAttribute("data-admin-theme", "dark");
});

test("rebuilt admin shell renders cleanly across themes and desktop breakpoints", async ({ page, expectConsoleError }) => {
  // Organizations is the representative screen here: it has the fullest set
  // of Phase 4 primitives (PageHeader, search, filters, SortableHeader,
  // DataTable, EmptyState, dialogs) of any single rebuilt screen.
  await openAdmin(page, "/admin/organizations", expectConsoleError);

  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => window.localStorage.setItem("showroom.adminTheme", value), theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-admin-theme", theme);

    for (const width of [1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole("button", { name: "Create organization" }).first()).toBeVisible();
      await assertNoSeriousA11yViolations(page);
    }
  }
});

test("below 1024px every admin route shows the desktop-only gate instead of content", async ({ page, expectConsoleError }) => {
  expectConsoleError("Failed to load resource: the server responded with a status of 401 (Unauthorized)");
  expectConsoleError("Failed to load resource: the server responded with a status of 401 (Unauthorized)");
  await page.setViewportSize({ width: 800, height: 900 });
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  await page.goto("/admin");
  await expect(page.getByText("Desktop screen required")).toBeVisible();
  await expect(page.getByLabel("Username")).toHaveCount(0);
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
    key: "models/binhhoa-test.glb",
    kind: "MODEL",
    status,
    mimeType: "model/gltf-binary",
    sizeBytes: 12,
    checksum: null,
    metadata: { extension: ".glb", upload: { state: "COMPLETED" } },
    validationErrors: status === "INVALID" ? [{ code: "INVALID_GLB_HEADER", message: "Invalid" }] : null,
    lastValidatedAt: new Date().toISOString(),
    publicUrl: "https://assets.example/models/binhhoa-test.glb",
    referencedBy: [],
  };
}
