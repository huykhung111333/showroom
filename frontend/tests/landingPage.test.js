import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(new URL("../src/public/PublicWebsite.jsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const mainEntry = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const robots = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");

describe("redesigned public landing page", () => {
  it("uses an editorial hero with explicit product and showroom paths", () => {
    assert.ok(source.includes("public-landing-hero-index"));
    assert.ok(source.includes("public-landing-hero-frame"));
    assert.ok(source.includes('to="/products"'));
    assert.ok(source.includes('to="/showrooms"'));
  });

  it("uses asymmetric feature cards and reduced-motion safeguards", () => {
    assert.ok(source.includes("public-landing-feature-card--wide"));
    assert.ok(styles.includes("prefers-reduced-motion: reduce"));
    assert.ok(styles.includes(".public-landing-feature-card--wide"));
  });

  it("uses real showroom thumbnails when available and a light landing-specific fallback", () => {
    assert.ok(source.includes("showroom.thumbnailUrl"));
    assert.ok(source.includes('className="public-catalog-thumb public-catalog-thumb--showroom"'));
    assert.ok(styles.includes(".public-landing .public-catalog-card"));
    assert.ok(styles.includes(".public-landing .public-products-card__media"));
  });

  it("keeps the public header background full-width on desktop", () => {
    assert.match(
      styles,
      /\/\* Final public geometry overrides[\s\S]*?\.public-site--content \.public-header,\s*\.public-site--landing \.public-header\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*none;[^}]*border-bottom:\s*0;/,
    );
  });

  it("provides safe default search metadata and excludes admin routes", () => {
    assert.match(indexHtml, /<meta name="description" content="[^"]+"/);
    // The admin noindex logic lives in main.jsx (not an inline <script> in
    // index.html) so the frontend CSP can ship script-src without
    // 'unsafe-inline' (SEC-001/SEC-002).
    assert.doesNotMatch(indexHtml, /<script>/);
    assert.match(mainEntry, /location\.pathname === '\/admin'/);
    assert.match(mainEntry, /location\.pathname\.startsWith\('\/admin\/'\)/);
    assert.match(mainEntry, /name = 'robots'/);
    assert.match(mainEntry, /content = 'noindex, nofollow'/);
    assert.match(robots, /User-agent: \*/);
    assert.match(robots, /Allow: \//);
    assert.match(robots, /Disallow: \/admin\//);
  });
});
