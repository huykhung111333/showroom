import { expect, test } from "@playwright/test";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { env } from "node:process";

const STABILIZE_MS = 3_000;
const FPS_SAMPLE_MS = 5_000;
const STABLE_CI_BUDGETS = {
  assetRequests: 2,
  largestJsChunkBytes: 800_000,
  totalJsBytes: 1_500_000,
  glbBytes: 40_000_000,
  hdrBytes: 110_000_000,
};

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
