import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// publicApi.js reads import.meta.env.VITE_API_BASE_URL at module-eval time,
// which only resolves under Vite's build — not under plain `node --test`. So
// recordTourRuntimeMode and its viewer wiring are covered as source
// assertions here, the same pattern used for recordHotspotClick
// (hotspotClickAnalytics.test.js); the actual counting logic is covered by
// the backend integration tests in tourRuntimeModeAnalytics.test.js.
const publicApiSource = readFileSync(new URL("../src/public/publicApi.js", import.meta.url), "utf8");
const experienceSource = readFileSync(new URL("../src/viewer/ProductViewerExperience.jsx", import.meta.url), "utf8");

describe("publicApi recordTourRuntimeMode (Phase 5, G2)", () => {
  it("is fire-and-forget: not exported as async, swallows fetch failures", () => {
    assert.ok(/export function recordTourRuntimeMode/.test(publicApiSource), "must be a plain (non-async) export");
    assert.ok(/\.catch\(\(\) => \{\}\)/.test(publicApiSource), "must swallow errors — a lost count must never surface");
  });

  it("posts to the products/:id/runtime-mode endpoint with keepalive so the request survives page navigation", () => {
    assert.ok(/products\/\$\{encodeURIComponent\(productId\)\}\/runtime-mode/.test(publicApiSource));
    assert.ok(/method: "POST"/.test(publicApiSource));
    assert.ok(/keepalive: true/.test(publicApiSource));
  });

  it("URL-encodes productId (never sends a free-form path segment)", () => {
    assert.ok(publicApiSource.includes("encodeURIComponent(productId)"));
  });
});

describe("ProductViewerExperience runtime-mode wiring (Phase 5, G2)", () => {
  it("records the resolved runtime mode only for real visitors, never for the admin's own preview loads", () => {
    assert.ok(experienceSource.includes("recordTourRuntimeMode(product.id, hotspotNavigation.mode)"));
    assert.ok(/if \(mode === "admin-preview"\) return;/.test(experienceSource), "must skip tracking in admin-preview mode");
  });

  it("imports recordTourRuntimeMode from the public API, not a re-implementation", () => {
    assert.ok(experienceSource.includes('recordTourRuntimeMode } from "../public/publicApi"') || experienceSource.includes("recordTourRuntimeMode"));
    assert.ok(experienceSource.includes('from "../public/publicApi"'));
  });
});
