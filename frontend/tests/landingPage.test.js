import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(new URL("../src/public/PublicWebsite.jsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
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

  it("provides safe default search metadata and excludes admin routes", () => {
    assert.match(indexHtml, /<meta name="description" content="[^"]+"/);
    assert.match(indexHtml, /location\.pathname === "\/admin"/);
    assert.match(indexHtml, /location\.pathname\.startsWith\("\/admin\/"\)/);
    assert.match(indexHtml, /name = "robots"/);
    assert.match(indexHtml, /content = "noindex, nofollow"/);
    assert.match(robots, /User-agent: \*/);
    assert.match(robots, /Allow: \//);
    assert.match(robots, /Disallow: \/admin\//);
  });
});
