import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";

const __dir = dirname(fileURLToPath(import.meta.url));
const read = (path) => readFileSync(join(__dir, path), "utf8");
const publicWebsite = read("../src/public/PublicWebsite.jsx");
const css = read("../src/index.css");

function ruleBlock(selector) {
  const blocks = [];
  let start = 0;
  while (start < css.length) {
    const open = css.indexOf(`${selector} {`, start);
    if (open === -1) break;
    const close = css.indexOf("}", open);
    blocks.push(css.slice(open, close + 1));
    start = close + 1;
  }
  return blocks.join("\n");
}

describe("Public product catalog presentation", () => {
  it("uses a dedicated visual fallback instead of exposing the raw icon on missing thumbnails", () => {
    assert.match(publicWebsite, /className="public-card-visual-fallback"/);
    assert.match(css, /\.public-card-visual-fallback\s*\{/);
  });

  it("presents the result count as a distinct, tabular data value", () => {
    assert.match(publicWebsite, /className="public-products-summary__count"/);
    assert.match(ruleBlock(".public-products-summary .public-products-summary__count"), /inline-flex/);
    assert.match(ruleBlock(".public-products-summary__count > :first-child"), /font-variant-numeric:\s*tabular-nums/);
  });

  it("keeps grid cards equal-height and anchors their detail action in a footer", () => {
    assert.match(ruleBlock(".public-catalog-layout--grid .public-products-card"), /display:\s*flex/);
    assert.match(ruleBlock(".public-catalog-layout--grid .public-products-card__link"), /min-height:\s*0/);
    assert.match(ruleBlock(".public-catalog-layout--grid .public-products-card__body"), /flex:\s*1/);
    assert.match(ruleBlock(".public-catalog-layout--grid .public-products-card__body"), /padding-bottom:\s*6px/);
    assert.match(ruleBlock(".public-catalog-layout--grid .public-products-card__detail-link"), /border-top:/);
  });

  it("uses an information-first list row with a non-overlay secondary action", () => {
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__body"), /align-items:\s*flex-start/);
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__body"), /align-self:\s*stretch/);
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__detail-link"), /position:\s*static/);
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__detail-link"), /align-self:\s*auto/);
  });

  it("keeps quick preview and product detail actions together in a compact card footer", () => {
    assert.match(publicWebsite, /className="public-products-card__footer"/);
    assert.match(publicWebsite, /className="public-products-card__preview-link"/);
    assert.match(publicWebsite, /t\("quickView\.ariaLabel", \{ name: product\.name \}\)/);
    assert.match(ruleBlock(".public-products-card__detail-link"), /border:\s*0/);
  });

  it("uses compact icon-only catalog indicators backed by product data", () => {
    assert.match(publicWebsite, /className="public-products-card__demo-indicators"/);
    assert.match(publicWebsite, /t\("products\.catalogViews"/);
    assert.match(publicWebsite, /t\("products\.catalogSaves"/);
    assert.match(publicWebsite, /t\("products\.catalogTrending"/);
    assert.match(ruleBlock(".public-products-card__footer"), /min-height:\s*24px/);
  });

  it("renders list-card metadata and engagement figures from the catalog response", () => {
    assert.match(publicWebsite, /product\.catalogMetadata/);
    assert.match(publicWebsite, /className="public-products-card__metadata"/);
    assert.match(publicWebsite, /formatCatalogMetric\(catalog\?\.views/);
    assert.match(css, /\.public-catalog-layout--list \.public-products-card__metadata\s*\{/);
  });

  it("adds a compact visual product profile to fill list-card detail space", () => {
    assert.match(publicWebsite, /className="public-products-card__catalog-traits"/);
    assert.match(publicWebsite, /className="public-products-card__swatches"/);
    assert.match(publicWebsite, /products\.catalog3dReady/);
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__catalog-traits"), /display:\s*flex/);
  });

  it("keeps list-card supporting information compact and grouped with its action", () => {
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__body"), /justify-content:\s*flex-start/);
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__content-link"), /flex:\s*1/);
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__content-link"), /align-content:\s*space-between/);
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__footer"), /justify-content:\s*space-between/);
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__metadata"), /display:\s*flex/);
    assert.match(ruleBlock(".public-catalog-layout--list .public-products-card__preview-link"), /display:\s*none/);
  });

  it("gives the custom sort select a readable leading inset", () => {
    assert.match(ruleBlock(".public-catalog-control select"), /padding-left:\s*14px/);
  });
});
