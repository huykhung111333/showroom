import { expect, test } from "./clean-browser.js";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { env } from "node:process";

const STABILIZE_MS = 3_000;
const FPS_SAMPLE_MS = 5_000;
const API_BASE_URL = `http://localhost:${env.E2E_BACKEND_PORT ?? "4100"}`;
const ADMIN_HEADERS = { "x-admin-api-key": "test-admin-key" };
const STABLE_CI_BUDGETS = {
  assetRequests: 2,
  editorPlacements: 100,
  editorP95FrameTimeMs: 16.7,
  editorFps: 60,
  largestJsChunkBytes: 800_000,
  totalJsBytes: 1_500_000,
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

test("reports a reliable showroom performance baseline", async ({ page }, testInfo) => {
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
  await page.goto("/showroom/chair");
  await page.locator(".product-configurator").waitFor({ state: "visible", timeout: 60_000 });
  await page.locator(".showroom-loading-overlay").waitFor({ state: "detached", timeout: 120_000 });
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

  expect(chunks.largestBytes, "largest production JS chunk budget").toBeLessThanOrEqual(
    STABLE_CI_BUDGETS.largestJsChunkBytes,
  );
  expect(chunks.count, "production build chunks must exist before performance tests").toBeGreaterThan(0);
  expect(chunks.totalBytes, "total production JS budget").toBeLessThanOrEqual(
    STABLE_CI_BUDGETS.totalJsBytes,
  );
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

test("reports showroom editor 100-placement interaction performance", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const showroom = await createShowroom(page, `Perf Editor ${Date.now()}`);
  try {
    const assetsResponse = await page.request.get(`${API_BASE_URL}/api/admin/assets?kind=MODEL&status=READY`, { headers: ADMIN_HEADERS });
    expect(assetsResponse.ok()).toBe(true);
    const assets = await assetsResponse.json();
    expect(assets.length, "perf fixture requires at least one READY model asset").toBeGreaterThan(0);
    const asset = assets[0];
    const placements = Array.from({ length: STABLE_CI_BUDGETS.editorPlacements }, (_, index) => ({
      id: `perf-placement-${index}`,
      localId: `perf-placement-${index}`,
      assetId: asset.id,
      asset,
      linkedProductId: null,
      instanceLabel: `Perf placement ${index + 1}`,
      position: [(index % 10) * 1.4 - 6.3, 0, Math.floor(index / 10) * 1.4 - 6.3],
      rotation: [0, (index % 8) * 0.15, 0],
      scale: [1, 1, 1],
      visible: true,
      isInteractive: true,
      editorLocked: false,
    }));
    const saved = await page.request.patch(`${API_BASE_URL}/api/admin/showrooms/${showroom.id}/draft`, {
      headers: ADMIN_HEADERS,
      data: {
        version: showroom.draft.version,
        config: { ...showroom.draft.configSnapshot, placements },
      },
    });
    expect(saved.ok()).toBe(true);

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
    await openAdmin(page, `/admin/showrooms/${showroom.id}/edit`);
    await page.locator("canvas").waitFor({ state: "visible", timeout: 60_000 });
    await expect(page.locator(".v2-statusbar")).toContainText(`${STABLE_CI_BUDGETS.editorPlacements} placements`);
    const canvasUsableMs = Date.now() - startedAt;
    const environment = await inspectGraphicsEnvironment(page);
    await page.waitForTimeout(STABILIZE_MS);

    await page.mouse.move(860, 520);
    await page.mouse.down();
    await page.mouse.move(1180, 540, { steps: 16 });
    await page.mouse.move(940, 560, { steps: 16 });
    await page.mouse.up();
    const orbitInteractionFps = await sampleFps(page);
    const statusMetrics = await readEditorStatusMetrics(page);
    const networkSummary = summarizeNetwork(network);
    const baseline = {
      environment,
      timingsMs: { canvasUsable: canvasUsableMs },
      fps: {
        orbitInteraction: orbitInteractionFps,
        productionSuitable: environment.hardwareAccelerated && env.PERF_HEADED === "1",
      },
      editor: statusMetrics,
      assets: {
        requests: networkSummary.assetRequests,
        responseBodyBytes: networkSummary.assetBytes,
        glbBytes: networkSummary.glbBytes,
        hdrBytes: networkSummary.hdrBytes,
      },
    };

    console.log(`[showroom-editor-performance] ${JSON.stringify(baseline, null, 2)}`);
    await testInfo.attach("showroom-editor-performance.json", {
      body: JSON.stringify(baseline, null, 2),
      contentType: "application/json",
    });

    if (baseline.fps.productionSuitable) {
      expect(orbitInteractionFps.average, "editor 100-placement orbit FPS").toBeGreaterThanOrEqual(
        STABLE_CI_BUDGETS.editorFps,
      );
      expect(orbitInteractionFps.p95FrameTimeMs, "editor 100-placement p95 frame time").toBeLessThanOrEqual(
        STABLE_CI_BUDGETS.editorP95FrameTimeMs,
      );
    }
  } finally {
    await deleteShowroom(page, showroom.id);
  }
});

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

async function sampleFps(page) {
  return page.evaluate((sampleMs) => new Promise((resolve) => {
    const intervals = [];
    let previous;
    let started;
    const frame = (timestamp) => {
      started ??= timestamp;
      if (previous !== undefined) intervals.push(timestamp - previous);
      previous = timestamp;
      if (timestamp - started < sampleMs) {
        requestAnimationFrame(frame);
        return;
      }
      const sorted = intervals.toSorted((a, b) => a - b);
      const average = intervals.reduce((sum, value) => sum + value, 0) / intervals.length;
      const percentile = (ratio) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))];
      resolve({
        average: Math.round(1000 / average),
        p50: Math.round(1000 / percentile(0.5)),
        p95FrameTimeMs: Math.round(percentile(0.95) * 10) / 10,
        frames: intervals.length,
      });
    };
    requestAnimationFrame(frame);
  }), FPS_SAMPLE_MS);
}

async function collectProductionChunks() {
  const assetsDir = path.resolve(import.meta.dirname, "../dist/assets");
  const files = await readdir(assetsDir).catch(() => []);
  const chunks = [];
  for (const file of files.filter((name) => name.endsWith(".js"))) {
    chunks.push({ file, bytes: (await stat(path.join(assetsDir, file))).size });
  }
  chunks.sort((a, b) => b.bytes - a.bytes);
  return {
    count: chunks.length,
    totalBytes: chunks.reduce((sum, chunk) => sum + chunk.bytes, 0),
    largestBytes: chunks[0]?.bytes ?? 0,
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
  const text = await page.locator(".v2-statusbar").innerText();
  return { text };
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
  await page.goto(path);
  await page.getByLabel("Username").fill("testadmin");
  await page.getByLabel("Password").fill("testpassword");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.locator(".admin-login-screen").waitFor({ state: "hidden", timeout: 10_000 });
}
