import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// publicApi.js reads import.meta.env.VITE_API_BASE_URL at module-eval time,
// which only resolves under Vite's build — not under plain `node --test`.
// So recordHotspotClick and its viewer/admin wiring are covered as source
// assertions here, the same pattern used for other R3F/env-coupled pieces in
// this codebase (HotspotPin.jsx, etc.); the actual counting logic itself is
// covered by the backend integration tests in hotspotClickAnalytics.test.js.
const publicApiSource = readFileSync(new URL("../src/public/publicApi.js", import.meta.url), "utf8");
const experienceSource = readFileSync(new URL("../src/viewer/ProductViewerExperience.jsx", import.meta.url), "utf8");
const panelSource = readFileSync(new URL("../src/admin/editor/HotspotPanel.jsx", import.meta.url), "utf8");
const en = JSON.parse(readFileSync(new URL("../src/i18n/locales/en/editor.json", import.meta.url), "utf8"));
const vi = JSON.parse(readFileSync(new URL("../src/i18n/locales/vi/editor.json", import.meta.url), "utf8"));

describe("publicApi recordHotspotClick (T4.3)", () => {
  it("is fire-and-forget: not exported as async, swallows fetch failures", () => {
    assert.ok(/export function recordHotspotClick/.test(publicApiSource), "must be a plain (non-async) export");
    assert.ok(/\.catch\(\(\) => \{\}\)/.test(publicApiSource), "must swallow errors — a lost click must never surface");
  });

  it("posts to the hotspots/:id/click endpoint with keepalive so the request survives page navigation", () => {
    assert.ok(/hotspots\/\$\{encodeURIComponent\(hotspotId\)\}\/click/.test(publicApiSource));
    assert.ok(/method: "POST"/.test(publicApiSource));
    assert.ok(/keepalive: true/.test(publicApiSource));
  });

  it("URL-encodes both productId and hotspotId (never sends free-form path segments)", () => {
    assert.ok(publicApiSource.includes("encodeURIComponent(productId)"));
    assert.ok(publicApiSource.includes("encodeURIComponent(hotspotId)"));
  });
});

describe("ProductViewerExperience hotspot click wiring (T4.3)", () => {
  it("records a click only for real visitors, never for the admin's own preview clicks", () => {
    assert.ok(experienceSource.includes("recordHotspotClick(product.id, hotspotId)"));
    assert.ok(/if \(mode !== "admin-preview"\) recordHotspotClick/.test(experienceSource), "must skip tracking in admin-preview mode");
  });

  it("imports recordHotspotClick from the public API, not a re-implementation", () => {
    assert.ok(experienceSource.includes('from "../public/publicApi"'));
  });
});

describe("HotspotPanel click-count badge (T4.3)", () => {
  it("reads hotspotClickCounts from the store and renders a badge only when count > 0", () => {
    assert.ok(panelSource.includes("s.hotspotClickCounts"));
    assert.ok(/clickCount > 0 &&/.test(panelSource), "must not render an empty/zero badge");
    assert.ok(panelSource.includes("pe-hotspot-card-clicks"));
  });

  it("defines the click-count label in both locales", () => {
    for (const dict of [en, vi]) {
      assert.equal(typeof dict.hotspotPanel.clickCount_other, "string");
    }
  });
});
