import { expect, test } from "./clean-browser.js";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { env } from "node:process";
import { gzipSync } from "node:zlib";

const STABILIZE_MS = 3_000;
const FPS_SAMPLE_MS = 5_000;
const API_BASE_URL = `http://localhost:${env.E2E_BACKEND_PORT ?? "4100"}`;
const ADMIN_HEADERS = { "x-admin-api-key": "test-admin-key" };
const STABLE_CI_BUDGETS = {
  assetRequests: 2,
  editorPlacements: 100,
  editorP95FrameTimeMs: 16.7,
  editorFps: 60,
  largestJsChunkGzipBytes: 600 * 1024,
  glbBytes: 40_000_000,
  hdrBytes: 110_000_000,
};
const PUBLIC_WEB_PROFILES = [
  {
    id: "fast-4g",
    latencyMs: 20,
    downloadBytesPerSecond: (4 * 1024 * 1024) / 8,
    uploadBytesPerSecond: (3 * 1024 * 1024) / 8,
    lcpBudgetMs: 2_500,
  },
  {
    id: "slow-3g",
    latencyMs: 400,
    downloadBytesPerSecond: (400 * 1024) / 8,
    uploadBytesPerSecond: (400 * 1024) / 8,
    lcpBudgetMs: 6_000,
  },
];

test.skip(env.PERF_DEBUG !== "1", "Run manually with PERF_DEBUG=1");
test.setTimeout(180_000);

test("reports a reliable product viewer performance baseline", async ({ page }, testInfo) => {
  const network = [];
  page.on("requestfinished", async (request) => {
    const response = await request.response();
    const sizes = await request.sizes().catch(() => null);
    network.push({
      url: request.url(),
      resourceType: request.resourceType(),
      status: response?.status() ?? null,
      responseBodyBytes: sizes?.responseBodySize ?? 0,
    });
  });

  const startedAt = Date.now();
  await page.goto("/products/chair/view");
  await expect(page.locator(".public-product-viewer")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".public-product-viewer")).toHaveAttribute(
    "data-scene-preparation",
    /ready|degraded|failed/,
    { timeout: 120_000 },
  );
  await expect(page.locator(".pv-loading-overlay")).toHaveCount(0);
  await page.locator("canvas").waitFor({ state: "visible" });
  const canvasUsableMs = Date.now() - startedAt;

  const environment = await inspectGraphicsEnvironment(page);
  const resources = await collectResourceMetrics(page);
  const chunks = await collectProductionChunks();

  await page.waitForTimeout(STABILIZE_MS);
  const productViewFps = await sampleFps(page);

  await page.mouse.move(420, 360);
  await page.mouse.down();
  await page.mouse.move(560, 360, { steps: 8 });
  await page.mouse.up();
  const orbitInteractionFps = await sampleFps(page);

  const networkSummary = summarizeNetwork(network);
  const baseline = {
    environment,
    timingsMs: {
      canvasUsable: canvasUsableMs,
      productConfig: findDuration(resources, /\/api\/products\/chair\/config$/),
      glb: findDuration(resources, /\.glb(?:\?|$)/),
      hdr: findDuration(resources, /\.hdr(?:\?|$)/),
    },
    fps: {
      productView: productViewFps,
      orbitInteraction: orbitInteractionFps,
      productionSuitable: environment.hardwareAccelerated && env.PERF_HEADED === "1",
    },
    assets: {
      requests: networkSummary.assetRequests,
      responseBodyBytes: networkSummary.assetBytes,
      glbBytes: networkSummary.glbBytes,
      hdrBytes: networkSummary.hdrBytes,
    },
    productionJs: chunks,
  };

  console.log(`[performance-baseline] ${JSON.stringify(baseline, null, 2)}`);
  await testInfo.attach("performance-baseline.json", {
    body: JSON.stringify(baseline, null, 2),
    contentType: "application/json",
  });

  expect(chunks.largestGzipBytes, "largest production JS chunk gzip budget").toBeLessThanOrEqual(
    STABLE_CI_BUDGETS.largestJsChunkGzipBytes,
  );
  expect(chunks.count, "production build chunks must exist before performance tests").toBeGreaterThan(0);
  expect(networkSummary.assetRequests, "expected one GLB and one HDR request").toBeLessThanOrEqual(
    STABLE_CI_BUDGETS.assetRequests,
  );
  expect(networkSummary.assetBytes, "asset response sizes must be measurable").toBeGreaterThan(0);
  expect(networkSummary.glbBytes, "primary GLB response-size budget").toBeLessThanOrEqual(
    STABLE_CI_BUDGETS.glbBytes,
  );
  expect(networkSummary.hdrBytes, "primary HDR response-size budget").toBeLessThanOrEqual(
    STABLE_CI_BUDGETS.hdrBytes,
  );

  if (env.PERF_REQUIRE_HARDWARE_GPU === "1") {
    expect(
      baseline.fps.productionSuitable,
      `FPS production measurement requires headed hardware acceleration; renderer=${environment.renderer}, headed=${env.PERF_HEADED === "1"}`,
    ).toBe(true);
  }
});

for (const placementCount of [50, 200, 500]) {
  test(`records showroom editor ${placementCount}-placement interaction performance`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.addInitScript(() => {
      window.__showroomEditorLongTasks = { count: 0, totalMs: 0, maxMs: 0 };
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__showroomEditorLongTasks.count += 1;
            window.__showroomEditorLongTasks.totalMs += entry.duration;
            window.__showroomEditorLongTasks.maxMs = Math.max(window.__showroomEditorLongTasks.maxMs, entry.duration);
          }
        }).observe({ type: "longtask", buffered: true });
      } catch {
        // Long-task timing is optional in browsers that do not expose it.
      }
    });
    const showroom = await createShowroom(page, `Perf Editor ${placementCount} ${Date.now()}`);
    try {
      const assetsResponse = await page.request.get(`${API_BASE_URL}/api/admin/assets?kind=MODEL&status=READY`, { headers: ADMIN_HEADERS });
      expect(assetsResponse.ok()).toBe(true);
      const assetPayload = await assetsResponse.json();
      const assets = assetPayload.data ?? [];
      expect(assets.length, "perf fixture requires at least one READY model asset").toBeGreaterThan(0);
      const saved = await page.request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
        headers: ADMIN_HEADERS,
        data: {
          version: showroom.draft.version,
          config: { ...showroom.draft.configSnapshot, placements: createPerfPlacements(placementCount, assets[0]) },
        },
      });
      if (!saved.ok()) throw new Error(`Could not save ${placementCount}-placement performance fixture: ${await saved.text()}`);

      const network = [];
      page.on("requestfinished", async (request) => {
        const response = await request.response();
        const sizes = await request.sizes().catch(() => null);
        network.push({ url: request.url(), resourceType: request.resourceType(), status: response?.status() ?? null, responseBodyBytes: sizes?.responseBodySize ?? 0 });
      });

      const startedAt = Date.now();
      await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
      await page.locator("canvas").waitFor({ state: "visible", timeout: 90_000 });
      await expect(page.locator(".v2-statusbar")).toContainText(`${placementCount} placements`);
      const canvasUsableMs = Date.now() - startedAt;
      const environment = await inspectGraphicsEnvironment(page);
      await page.waitForTimeout(STABILIZE_MS);

      await page.mouse.move(860, 520);
      await page.mouse.down();
      await page.mouse.move(1180, 540, { steps: 16 });
      await page.mouse.move(940, 560, { steps: 16 });
      await page.mouse.up();
      const orbitInteractionFps = await sampleFps(page);
      const baseline = {
        fixture: { placementCount, modelAssetId: assets[0].id },
        environment,
        timingsMs: { canvasUsable: canvasUsableMs },
        longTasks: await page.evaluate(() => window.__showroomEditorLongTasks),
        fps: { orbitInteraction: orbitInteractionFps, productionSuitable: environment.hardwareAccelerated && env.PERF_HEADED === "1" },
        editor: await readEditorStatusMetrics(page),
        assets: summarizeNetwork(network),
      };

      console.log(`[showroom-editor-performance] ${JSON.stringify(baseline, null, 2)}`);
      await testInfo.attach(`showroom-editor-${placementCount}-placement-performance.json`, {
        body: JSON.stringify(baseline, null, 2), contentType: "application/json",
      });

      if (placementCount === 50 && baseline.fps.productionSuitable) {
        expect(orbitInteractionFps.average, "editor 50-placement orbit FPS").toBeGreaterThanOrEqual(STABLE_CI_BUDGETS.editorFps);
        expect(orbitInteractionFps.p95FrameTimeMs, "editor 50-placement p95 frame time").toBeLessThanOrEqual(STABLE_CI_BUDGETS.editorP95FrameTimeMs);
      }
    } finally {
      await deleteShowroom(page, showroom.id);
    }
  });
}

for (const placementCount of [50, 200, 500]) {
  test(`records public viewer ${placementCount}-placement cold and warm performance`, async ({ page, request }, testInfo) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.addInitScript(() => {
      window.__showroomViewerLongTasks = { count: 0, maxMs: 0, totalMs: 0 };
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            window.__showroomViewerLongTasks.count += 1;
            window.__showroomViewerLongTasks.maxMs = Math.max(window.__showroomViewerLongTasks.maxMs, entry.duration);
            window.__showroomViewerLongTasks.totalMs += entry.duration;
          }
        }).observe({ type: "longtask", buffered: true });
      } catch {
        // Long-task reporting is optional; keep the browser benchmark portable.
      }
    });

    const showroom = await createShowroom(page, `Perf Viewer ${placementCount} ${Date.now()}`);
    try {
      const assetsResponse = await request.get(`${API_BASE_URL}/api/admin/assets?kind=MODEL&status=READY`, { headers: ADMIN_HEADERS });
      expect(assetsResponse.ok()).toBe(true);
      const assetPayload = await assetsResponse.json();
      const assets = assetPayload.data ?? [];
      expect(assets.length, "public viewer fixture requires a READY model asset").toBeGreaterThan(0);
      const saved = await request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
        headers: ADMIN_HEADERS,
        data: {
          version: showroom.draft.version,
          config: {
            ...showroom.draft.configSnapshot,
            placements: createPublicPerfPlacements(placementCount, assets.slice(0, 8)),
          },
        },
      });
      expect(saved.ok(), `save public ${placementCount}-placement fixture: ${await saved.text()}`).toBe(true);
      const published = await request.post(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/publish`, { headers: ADMIN_HEADERS });
      expect(published.ok(), `publish public ${placementCount}-placement fixture: ${await published.text()}`).toBe(true);

      const network = [];
      page.on("requestfinished", async (requestEntry) => {
        const response = await requestEntry.response();
        const sizes = await requestEntry.sizes().catch(() => null);
        network.push({
          url: requestEntry.url(),
          resourceType: requestEntry.resourceType(),
          status: response?.status() ?? null,
          responseBodyBytes: sizes?.responseBodySize ?? 0,
        });
      });

      const coldStartedAt = Date.now();
      await page.goto(`/showrooms/${showroom.id}/enter`);
      await waitForPublicViewerReady(page);
      const coldCanvasUsableMs = Date.now() - coldStartedAt;
      const environment = await inspectGraphicsEnvironment(page);
      const coldFps = await sampleFpsFor(page, 2_000);

      const warmStartedAt = Date.now();
      await page.reload();
      await waitForPublicViewerReady(page);
      const warmCanvasUsableMs = Date.now() - warmStartedAt;
      const warmFps = await sampleFpsFor(page, 2_000);
      const evidence = {
        fixture: {
          placementCount,
          distinctModelAssets: new Set(createPublicPerfPlacements(placementCount, assets.slice(0, 8)).map((placement) => placement.assetId)).size,
        },
        environment,
        timingsMs: { coldCanvasUsable: coldCanvasUsableMs, warmCanvasUsable: warmCanvasUsableMs },
        fps: { cold: coldFps, warm: warmFps, productionSuitable: environment.hardwareAccelerated && env.PERF_HEADED === "1" },
        longTasks: await page.evaluate(() => window.__showroomViewerLongTasks),
        assets: summarizeNetwork(network),
        resources: await collectResourceMetrics(page),
      };
      console.log(`[showroom-viewer-performance] ${JSON.stringify(evidence, null, 2)}`);
      await testInfo.attach(`showroom-viewer-${placementCount}-placement-performance.json`, {
        body: JSON.stringify(evidence, null, 2), contentType: "application/json",
      });
      expect(coldFps.frames, "public viewer must render frames").toBeGreaterThan(0);
      if (evidence.fps.productionSuitable) {
        expect(coldFps.p95FrameTimeMs, "public viewer cold p95 frame time").toBeLessThanOrEqual(33);
        expect(evidence.longTasks.maxMs, "public viewer interaction long task").toBeLessThanOrEqual(100);
      }
    } finally {
      await request.post(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/status`, {
        headers: ADMIN_HEADERS,
        data: { status: "ARCHIVED" },
      });
      await deleteShowroom(page, showroom.id);
    }
  });
}

for (const lightCount of [0, 4, 8, 12]) {
  test(`records the cinematic lighting budget matrix for ${lightCount} lights`, async ({
    page,
    request,
  }, testInfo) => {
    // 4/8/12-light matrices each execute 18 active render samples (three
    // shadow/effect scenarios × three quality tiers). Keep the measurement
    // complete on software-rendered CI rather than silently dropping cases.
    test.setTimeout(900_000);
    await runLightingMatrixForCount({
      lightCount,
      page,
      request,
      testInfo,
    });
  });
}

test("records public catalog web vitals on the approved network profiles", async ({ page }, testInfo) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await page.addInitScript(() => {
    window.__showroomWebVitals = { cls: 0, lcp: 0 };
    new PerformanceObserver((list) => {
      const entries = list.getEntries();
      window.__showroomWebVitals.lcp = entries.at(-1)?.startTime ?? 0;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.__showroomWebVitals.cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });

  const evidence = [];
  for (const profile of PUBLIC_WEB_PROFILES) {
    await cdp.send("Network.clearBrowserCache");
    await applyNetworkProfile(cdp, profile);
    await page.goto("/", { waitUntil: "networkidle" });
    await page.waitForTimeout(1_000);
    const metrics = await page.evaluate(() => ({
      cls: window.__showroomWebVitals.cls,
      lcpMs: Math.round(window.__showroomWebVitals.lcp),
    }));
    evidence.push({ profile, metrics });
  }

  await applyNetworkProfile(cdp, {
    id: "unthrottled",
    latencyMs: 0,
    downloadBytesPerSecond: -1,
    uploadBytesPerSecond: -1,
  });
  console.log(`[public-web-vitals] ${JSON.stringify(evidence, null, 2)}`);
  await testInfo.attach("public-web-vitals.json", {
    body: JSON.stringify({
      kind: "synthetic-local",
      fieldData: false,
      route: "/",
      evidence,
    }, null, 2),
    contentType: "application/json",
  });

  for (const result of evidence) {
    expect(result.metrics.lcpMs, `${result.profile.id} must produce LCP`).toBeGreaterThan(0);
    expect(result.metrics.lcpMs, `${result.profile.id} LCP`).toBeLessThanOrEqual(
      result.profile.lcpBudgetMs,
    );
    expect(result.metrics.cls, `${result.profile.id} CLS`).toBeLessThan(0.1);
  }
});

async function applyNetworkProfile(cdp, profile) {
  const networkState = {
    latency: profile.latencyMs,
    downloadThroughput: profile.downloadBytesPerSecond,
    uploadThroughput: profile.uploadBytesPerSecond,
    connectionType: profile.id === "fast-4g"
      ? "cellular4g"
      : profile.id === "slow-3g" ? "cellular3g" : "none",
  };
  await cdp.send("Network.emulateNetworkConditionsByRule", {
    offline: false,
    matchedNetworkConditions: [{
      urlPattern: "",
      ...networkState,
      packetLoss: 0,
      packetQueueLength: 0,
      packetReordering: false,
    }],
  });
  await cdp.send("Network.overrideNetworkState", {
    offline: false,
    ...networkState,
  });
}

function createPerfPlacements(count, asset) {
  const columns = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, index) => ({
    id: `perf-placement-${index}`,
    localId: `perf-placement-${index}`,
    assetId: asset.id,
    linkedProductId: null,
    instanceLabel: `Perf placement ${index + 1}`,
    position: [(index % columns) * 1.4 - ((columns - 1) * 1.4) / 2, 0, Math.floor(index / columns) * 1.4 - ((columns - 1) * 1.4) / 2],
    rotation: [0, (index % 8) * 0.15, 0],
    scale: [1, 1, 1],
    visible: true,
    isInteractive: true,
    editorLocked: false,
  }));
}

function createPublicPerfPlacements(count, assets) {
  const columns = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, index) => {
    const asset = assets[index % assets.length];
    return {
      id: `public-perf-placement-${index}`,
      localId: `public-perf-placement-${index}`,
      assetId: asset.id,
      linkedProductId: null,
      instanceLabel: `Public perf placement ${index + 1}`,
      position: [(index % columns) * 2 - ((columns - 1) * 2) / 2, 0, Math.floor(index / columns) * 2 - ((columns - 1) * 2) / 2],
      rotation: [0, (index % 8) * 0.15, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: false,
      editorLocked: false,
    };
  });
}

async function waitForPublicViewerReady(page) {
  await page.locator("canvas").waitFor({ state: "visible", timeout: 90_000 });
  await expect(page.locator(".v2-viewer-loading-overlay")).toHaveAttribute("aria-hidden", "true", { timeout: 90_000 });
}

async function inspectGraphicsEnvironment(page) {
  return page.locator("canvas").evaluate((canvas) => {
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    if (!gl) throw new Error("Showroom canvas has no WebGL context");
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = debug
      ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);
    const vendor = debug
      ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL)
      : gl.getParameter(gl.VENDOR);
    const software = /swiftshader|llvmpipe|software|microsoft basic render/i.test(renderer);
    return {
      renderer,
      vendor,
      version: gl.getParameter(gl.VERSION),
      shadingLanguageVersion: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
      hardwareAccelerated: !software,
      antialias: gl.getContextAttributes()?.antialias ?? null,
      devicePixelRatio: window.devicePixelRatio,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      drawingBuffer: { width: gl.drawingBufferWidth, height: gl.drawingBufferHeight },
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      maxRenderbufferSize: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    };
  });
}

async function collectResourceMetrics(page) {
  return page.evaluate(() =>
    performance.getEntriesByType("resource").map((entry) => ({
      name: entry.name,
      duration: Math.round(entry.duration),
      transferSize: entry.transferSize,
      encodedBodySize: entry.encodedBodySize,
      decodedBodySize: entry.decodedBodySize,
    })),
  );
}

async function runLightingMatrixForCount({
  lightCount,
  page,
  request,
  testInfo,
}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const showroom = await createShowroom(page, `Lighting Matrix ${lightCount} ${Date.now()}`);
  let draftVersion = showroom.draft.version;
  try {
    const assetsResponse = await page.request.get(
      `${API_BASE_URL}/api/admin/assets?kind=MODEL&status=READY`,
      { headers: ADMIN_HEADERS },
    );
    expect(assetsResponse.ok(), `load representative model fixture: ${await assetsResponse.text()}`).toBe(true);
    const { data: readyAssets = [] } = await assetsResponse.json();
    expect(readyAssets.length, "lighting matrix requires one READY model asset").toBeGreaterThan(0);
    const modelAsset = readyAssets[0];
    const representativePlacements = [{
      id: "lighting-matrix-chair",
      localId: "lighting-matrix-chair",
      assetId: modelAsset.id,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: true,
    }];
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    const environment = await inspectGraphicsEnvironment(page);
    const results = [];
    const renderScenarios = createLightingRenderScenarios()
      .filter((scenario) => scenario.lightCount === lightCount);

    for (const scenario of renderScenarios) {
      const saved = await request.patch(
        `${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`,
        {
          headers: ADMIN_HEADERS,
          data: {
            version: draftVersion,
            config: {
              ...showroom.draft.configSnapshot,
              placements: representativePlacements,
              lightingConfig: {
                ...showroom.draft.configSnapshot.lightingConfig,
                renderProfile: "studio-v2",
                shadowEnabled: true,
                ceilingLights: createMatrixLights(scenario.lightCount, scenario.shadowSpotCount),
                postProcessing: {
                  enabled: scenario.effectsEnabled,
                  ambientOcclusion: { enabled: scenario.effectsEnabled, intensity: 0.75 },
                  bloom: {
                    enabled: scenario.effectsEnabled,
                    strength: 0.12,
                    radius: 0.2,
                    threshold: 1.1,
                  },
                },
              },
            },
          },
        },
      );
      expect(saved.ok(), `save lighting matrix scenario ${scenario.id}: ${await saved.text()}`).toBe(true);
      const savedBody = await saved.json();
      draftVersion = savedBody.version;

      await page.reload();
      await openLightingWorkspace(page);
      await page.locator(".v2-lighting-disclosure", { hasText: "Post-processing" })
        .first()
        .locator("summary")
        .click();
      const canvas = page.locator("canvas");
      await canvas.waitFor({ state: "visible", timeout: 30_000 });
      const box = await canvas.boundingBox();
      expect(box).toBeTruthy();
      for (const qualityTier of ["high", "balanced", "constrained"]) {
        await page.getByRole("combobox", { name: /Device quality preview/ })
          .selectOption(qualityTier);
        await page.waitForTimeout(250);
        const renderCountBefore = Number(await canvas.getAttribute("data-render-count"));
        const activeFrameSamplePromise = sampleFpsFor(page, 800);
        await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.5);
        await page.mouse.down();
        const interactionDeadline = Date.now() + 800;
        let interactionDirection = 1;
        while (Date.now() < interactionDeadline) {
          const x = interactionDirection > 0 ? 0.6 : 0.4;
          await page.mouse.move(box.x + box.width * x, box.y + box.height * 0.5, { steps: 6 });
          interactionDirection *= -1;
        }
        await page.mouse.up();
        await expect.poll(
          async () => Number(await canvas.getAttribute("data-render-count")),
          { message: `R3F render count for ${scenario.id}-${qualityTier}` },
        ).toBeGreaterThan(renderCountBefore);
        const activeFrameSample = await activeFrameSamplePromise;
        const activeStatus = await readEditorStatusMetrics(page);
        const idle = await waitForRenderIdle(page, canvas);
        const frameMetrics = {
          fps: activeFrameSample.average,
          p95FrameTimeMs: activeFrameSample.p95FrameTimeMs,
          sampledFrames: activeFrameSample.frames,
          renderedFrames: activeStatus.renderCount - renderCountBefore,
        };
        results.push({
          ...scenario,
          id: `${scenario.id}-${qualityTier}`,
          qualityTier,
          frameMetrics,
          idle,
          status: activeStatus,
        });
      }
    }

    const evidence = { environment, results };
    console.log(`[cinematic-lighting-matrix:${lightCount}] ${JSON.stringify(evidence, null, 2)}`);
    expect(results).toHaveLength(renderScenarios.length * 3);
    expect(results.every((result) => result.frameMetrics.renderedFrames > 0)).toBe(true);
    expect(results.every((result) => result.frameMetrics.sampledFrames > 0)).toBe(true);
    expect(results.every((result) => Number.isFinite(result.frameMetrics.p95FrameTimeMs))).toBe(true);
    expect(results.every((result) => result.idle.settled)).toBe(true);
    await testInfo.attach(`cinematic-lighting-matrix-${lightCount}.json`, {
      body: JSON.stringify(evidence, null, 2),
      contentType: "application/json",
    });
  } finally {
    await request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}`, {
      headers: ADMIN_HEADERS,
    });
  }
}

async function sampleFps(page) {
  return sampleFpsFor(page, FPS_SAMPLE_MS);
}

async function sampleFpsFor(page, sampleMs) {
  return page.evaluate((sampleMs) => new Promise((resolve) => {
    const intervals = [];
    let previous;
    let started;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      const sorted = intervals.toSorted((a, b) => a - b);
      const average = intervals.length > 0
        ? intervals.reduce((sum, value) => sum + value, 0) / intervals.length
        : null;
      const percentile = (ratio) => sorted[
        Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))
      ];
      resolve({
        average: average ? Math.round(1000 / average) : 0,
        p50: sorted.length > 0 ? Math.round(1000 / percentile(0.5)) : 0,
        p95FrameTimeMs: sorted.length > 0
          ? Math.round(percentile(0.95) * 10) / 10
          : null,
        frames: intervals.length,
      });
    };
    // Chromium may aggressively throttle requestAnimationFrame when multiple
    // benchmark pages run in parallel. Always settle so a throttled worker is
    // reported as zero frames instead of hanging until Playwright's test timeout.
    const deadline = setTimeout(finish, sampleMs + 2_000);
    const frame = (timestamp) => {
      if (settled) return;
      started ??= timestamp;
      if (previous !== undefined) intervals.push(timestamp - previous);
      previous = timestamp;
      if (timestamp - started < sampleMs) {
        requestAnimationFrame(frame);
        return;
      }
      finish();
    };
    requestAnimationFrame(frame);
  }), sampleMs);
}

function createLightingRenderScenarios() {
  const scenarios = [];
  for (const lightCount of [0, 4, 8, 12]) {
    for (const shadowSpotCount of [0, 1, 2]) {
      if (shadowSpotCount > lightCount) continue;
      for (const effectsEnabled of [false, true]) {
        scenarios.push({
          id: `${lightCount}-lights-${shadowSpotCount}-shadows-${effectsEnabled ? "effects" : "direct"}`,
          lightCount,
          shadowSpotCount,
          effectsEnabled,
        });
      }
    }
  }
  return scenarios;
}

function createMatrixLights(lightCount, shadowSpotCount) {
  return Array.from({ length: lightCount }, (_, index) => {
    const isShadowSpot = index < shadowSpotCount;
    const position = [(index % 4) * 2 - 3, 3.8, Math.floor(index / 4) * 2 - 2];
    return isShadowSpot
      ? {
          id: `matrix-spot-${index}`,
          type: "spot",
          label: `Matrix spot ${index + 1}`,
          enabled: true,
          position,
          target: [0, 0, 0],
          color: "#ffd7a3",
          intensity: 4,
          angle: 0.55,
          penumbra: 0.45,
          distance: 12,
          castShadow: true,
        }
      : {
          id: `matrix-panel-${index}`,
          type: "panel",
          label: `Matrix panel ${index + 1}`,
          enabled: true,
          position,
          color: "#ffffff",
          intensity: 3,
          width: 2,
          height: 1,
          rotation: [-Math.PI / 2, 0, 0],
        };
  });
}

async function collectProductionChunks() {
  const assetsDir = path.resolve(import.meta.dirname, "../dist/assets");
  const files = await readdir(assetsDir).catch(() => []);
  const chunks = [];
  for (const file of files.filter((name) => name.endsWith(".js"))) {
    const filePath = path.join(assetsDir, file);
    const content = await readFile(filePath);
    chunks.push({
      file,
      bytes: (await stat(filePath)).size,
      gzipBytes: gzipSync(content).byteLength,
    });
  }
  chunks.sort((a, b) => b.gzipBytes - a.gzipBytes);
  return {
    count: chunks.length,
    totalBytes: chunks.reduce((sum, chunk) => sum + chunk.bytes, 0),
    totalGzipBytes: chunks.reduce((sum, chunk) => sum + chunk.gzipBytes, 0),
    largestGzipBytes: chunks[0]?.gzipBytes ?? 0,
    chunks,
  };
}

function summarizeNetwork(entries) {
  const assets = entries.filter((entry) => /\.(?:glb|hdr)(?:\?|$)/i.test(entry.url));
  return {
    totalRequests: entries.length,
    totalResponseBodyBytes: entries.reduce((sum, entry) => sum + entry.responseBodyBytes, 0),
    assetRequests: assets.length,
    assetBytes: assets.reduce((sum, entry) => sum + entry.responseBodyBytes, 0),
    glbBytes: sumBytes(assets, /\.glb(?:\?|$)/i),
    hdrBytes: sumBytes(assets, /\.hdr(?:\?|$)/i),
  };
}

function sumBytes(entries, pattern) {
  return entries
    .filter((entry) => pattern.test(entry.url))
    .reduce((sum, entry) => sum + entry.responseBodyBytes, 0);
}

function findDuration(resources, pattern) {
  return resources.find((entry) => pattern.test(entry.name))?.duration ?? null;
}

async function readEditorStatusMetrics(page) {
  return page.locator(".v2-statusbar").evaluate((element) => ({
    text: element.innerText,
  })).then(async (status) => {
    const metrics = await page.locator("canvas").evaluate((element) => ({
      drawCalls: Number(element.dataset.drawCalls),
      p95FrameTimeMs: element.dataset.p95FrameTimeMs === ""
      ? null
      : Number(element.dataset.p95FrameTimeMs),
      renderCount: Number(element.dataset.renderCount),
      triangles: Number(element.dataset.triangles),
    }));
    return { ...status, ...metrics };
  });
}

// SwiftShader can take longer than the normal scene warm-up window to finish
// allocating effect/shadow resources. This remains an assertion that demand
// rendering stops; it only gives that bounded warm-up 30 seconds to happen.
async function waitForRenderIdle(page, canvas, timeoutMs = 30_000) {
  const startedAt = Date.now();
  const initialRenderCount = Number(await canvas.getAttribute("data-render-count"));
  let previousRenderCount = initialRenderCount;
  let stableWindows = 0;
  while (Date.now() - startedAt < timeoutMs) {
    await page.waitForTimeout(500);
    const renderCount = Number(await canvas.getAttribute("data-render-count"));
    if (renderCount === previousRenderCount) stableWindows += 1;
    else stableWindows = 0;
    previousRenderCount = renderCount;
    if (stableWindows >= 2) {
      return {
        initialRenderCount,
        settled: true,
        settledAfterMs: Date.now() - startedAt,
        settledRenderCount: renderCount,
      };
    }
  }
  return {
    initialRenderCount,
    settled: false,
    settledAfterMs: Date.now() - startedAt,
    settledRenderCount: previousRenderCount,
  };
}

async function createShowroom(page, name) {
  const response = await page.request.post(`${API_BASE_URL}/api/admin/showrooms`, {
    headers: ADMIN_HEADERS,
    data: { name },
  });
  expect(response.ok()).toBe(true);
  return response.json();
}

async function deleteShowroom(page, showroomId) {
  await page.request.delete(`${API_BASE_URL}/api/admin/showrooms/${showroomId}`, { headers: ADMIN_HEADERS });
}

async function openAdmin(page, path) {
  await page.addInitScript(() => window.localStorage.setItem("showroom.language", "en"));
  await page.goto(path);
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-login-screen").waitFor({ state: "hidden", timeout: 10_000 });
}

async function openLightingWorkspace(page) {
  const lookTab = page.getByRole("tab", { name: "Look", exact: true });
  if (await lookTab.isVisible()) {
    await lookTab.click();
    return;
  }

  await page.getByRole("button", { name: /^Workspace:/ }).click();
  await page.getByRole("menuitem", { name: "Look", exact: true }).click();
}
