import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(new URL("../src/public/PublicWebsite.jsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const mainEntry = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
const robots = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");
const vietnameseTranslations = readFileSync(new URL("../src/i18n/locales/vi/public.json", import.meta.url), "utf8");
const englishTranslations = readFileSync(new URL("../src/i18n/locales/en/public.json", import.meta.url), "utf8");

describe("redesigned public landing page", () => {
  it("uses an editorial hero with an explicit entrance into a showroom", () => {
    assert.ok(source.includes("public-landing-hero-index"));
    assert.ok(source.includes("public-landing-hero__visual"));
    assert.ok(styles.includes("hero-material-texture-v2.webp"));
    assert.ok(source.includes('to="/showrooms"'));
    assert.ok(source.includes('t("landing.ctaEnterShowroom")'));
  });

  it("uses a full-viewport background for the first landing view", () => {
    assert.match(
      styles,
      /\.public-site--landing \.public-landing-hero\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*none;[^}]*min-height:\s*calc\(100svh - 72px\);[^}]*background:/,
    );
  });

  it("uses a focused discovery journey and reduced-motion safeguards", () => {
    assert.ok(source.includes("public-landing-journey-list"));
    assert.ok(styles.includes("prefers-reduced-motion: reduce"));
    assert.ok(styles.includes(".public-landing-journey-step"));
  });

  it("pairs each discovery step with a local editorial image", () => {
    assert.ok(source.includes("/images/landing/journey-materials-v1.webp"));
    assert.ok(source.includes("/images/landing/journey-detail-v1.webp"));
    assert.ok(source.includes("/images/landing/journey-space-v1.webp"));
    assert.ok(source.includes("public-landing-journey-step__visual"));
    assert.ok(styles.includes(".public-landing-journey-step__visual"));
  });

  it("keeps the editorial image frames even across mixed source proportions", () => {
    assert.match(
      styles,
      /\.public-landing-journey-step__visual\s*\{[^}]*aspect-ratio:\s*4\s*\/\s*3/,
    );
  });

  it("uses real showroom thumbnails when available and a light landing-specific fallback", () => {
    assert.ok(source.includes("showroom.thumbnailUrl"));
    assert.ok(source.includes('className="public-landing-showroom-mosaic__cover"'));
    assert.ok(styles.includes(".public-landing-showroom-mosaic__cover"));
    assert.ok(styles.includes(".public-landing-products-layout"));
  });

  it("uses a controllable showroom carousel in the hero without loading the 3D viewer", () => {
    assert.ok(source.includes("public-landing-hero__visual"));
    assert.ok(source.includes("function LandingHeroCarousel"));
    assert.ok(source.includes('aria-roledescription="carousel"'));
    assert.ok(source.includes("public-landing-hero__carousel-controls"));
    assert.ok(source.includes("setInterval"));
    assert.ok(source.includes("buildHeroCarouselSlides"));
    assert.ok(source.includes("LANDING_HERO_FALLBACK_IMAGES"));
    assert.ok(source.includes("Math.max(heroSlides.length, 1)"));
    assert.ok(source.includes("showroom.thumbnailUrl"));
    assert.ok(source.includes('fetchPriority="high"'));
    assert.ok(source.includes('loading="eager"'));
    assert.ok(source.includes('event.currentTarget.src = "/images/landing/hero-showroom-fallback-v2.webp"'));
    assert.ok(styles.includes(".public-landing-hero__carousel"));
  });

  it("uses local editorial imagery when published showroom art is unavailable", () => {
    assert.ok(source.includes('/images/landing/hero-showroom-fallback-v2.webp'));
    assert.ok(styles.includes('url("/images/landing/cta-background-v2.webp")'));
  });

  it("uses the landing showroom policy for every direct-entry CTA", () => {
    assert.match(source, /import \{ selectLandingShowrooms, showroomEnterHref \} from "\.\/landingShowrooms\.js"/);
    assert.match(source, /const featuredShowroomTo = showroomEnterHref\(featuredShowroom\)/);
    assert.match(source, /const enterTo = showroomEnterHref\(showroom\)/);
    assert.match(source, /to=\{enterTo\}/);
  });

  it("does not render an empty showroom mosaic when no showroom is ready to feature", () => {
    assert.match(source, /\{landingShowrooms\.length > 0 \? \(/);
    assert.match(source, /<ShowroomMosaic showrooms=\{landingShowrooms\.slice\(0, 3\)\} \/>/);
    assert.ok(source.includes("public-landing-showroom-mosaic"));
  });

  it("uses published gallery images with text alternatives in the showroom mosaic", () => {
    assert.ok(source.includes("showroom.gallery.slice(0, 2)"));
    assert.ok(source.includes("image.altText ?? showroom.name"));
    assert.ok(source.includes('loading="lazy"'));
    assert.ok(source.includes('decoding="async"'));
    assert.match(styles, /public-landing-showroom-mosaic__details a\s*\{[^}]*min-height:\s*2\.75rem/);
  });

  it("keeps the visual-heavy product layout and journey backgrounds local", () => {
    assert.ok(source.includes("public-landing-products-layout"));
    assert.ok(styles.includes('url("/images/landing/products-background-v2.webp")'));
    assert.ok(styles.includes('url("/images/landing/journey-background-v2.webp")'));
  });

  it("explains the visitor journey instead of repeating generic platform features", () => {
    assert.ok(source.includes("public-landing-journey"));
    assert.ok(source.includes("landing.journeyTitle"));
    assert.ok(!source.includes("public-landing-feature-grid"));
  });

  it("labels the final showroom CTA consistently with its destination", () => {
    assert.match(source, /public-landing-button public-landing-button--primary" to="\/showrooms"/);
    assert.match(vietnameseTranslations, /"ctaButton": "Bắt đầu chuyến tham quan"/);
    assert.match(englishTranslations, /"ctaButton": "Start the visit"/);
  });

  it("uses an inviting, space-first voice across the landing experience", () => {
    assert.match(vietnameseTranslations, /"heroTitleLive": "Đừng chỉ xem\. Hãy bước vào\."/);
    assert.match(vietnameseTranslations, /"journeyTitle": "Một chuyến tham quan, theo nhịp của bạn\."/);
    assert.match(vietnameseTranslations, /"ctaButton": "Bắt đầu chuyến tham quan"/);
    assert.doesNotMatch(vietnameseTranslations, /"Nhìn thấy không gian trước khi bước vào\."/);

    assert.match(englishTranslations, /"heroTitleLive": "Don't just look\. Step in\."/);
    assert.match(englishTranslations, /"journeyTitle": "A visit that moves at your pace\."/);
    assert.match(englishTranslations, /"ctaButton": "Start the visit"/);
    assert.doesNotMatch(englishTranslations, /"See the room before you step into it\."/);
  });

  it("keeps product and showroom cards in the landing voice instead of reusing catalog CTAs", () => {
    assert.ok(source.includes('t("landing.productDetailCta")'));
    assert.ok(source.includes('t("landing.ctaEnterShowroom")'));
    assert.match(vietnameseTranslations, /"productDetailCta": "Nhìn kỹ hơn"/);
    assert.match(englishTranslations, /"productDetailCta": "Look closer"/);
  });

  it("extends the landing page with concrete discovery paths", () => {
    assert.ok(source.includes("public-landing-discovery"));
    assert.ok(source.includes("public-landing-discovery__list"));
    assert.ok(source.includes('to="/products"'));
    assert.ok(source.includes('to="/showrooms"'));
    assert.ok(source.includes('to="#landing-journey"'));
    assert.ok(styles.includes(".public-site--landing .public-landing-discovery__list"));
    assert.match(vietnameseTranslations, /"discoveryTitle": "Chọn cách bạn muốn khám phá"/);
    assert.match(englishTranslations, /"discoveryTitle": "Choose how you want to explore"/);
  });

  it("keeps showroom cards aligned", () => {
    assert.match(
      styles,
      /\.public-site--landing \.public-landing-showroom-mosaic\s*\{[^}]*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/,
    );
    assert.match(
      styles,
      /\.public-site--landing \.public-landing-showroom-mosaic__cover\s*\{[^}]*aspect-ratio:\s*4\s*\/\s*5/,
    );
  });

  it("labels Quick View metrics as illustrative demo data", () => {
    assert.match(source, /public-product-quick-view__details-disclaimer[\s\S]*?quickView\.demo\.disclaimer/);
    assert.match(vietnameseTranslations, /"disclaimer": "Các chỉ số bên dưới là dữ liệu minh hoạ/);
    assert.match(englishTranslations, /"disclaimer": "The metrics below are illustrative demo data/);
  });

  it("carries the landing voice through the shared footer tagline", () => {
    assert.match(vietnameseTranslations, /"tagline": "Những không gian 3D để sự tò mò có chỗ dẫn đường\."/);
    assert.match(englishTranslations, /"tagline": "3D spaces where curiosity can lead the way\."/);
  });

  it("reveals editorial sections on entry, aligns product cards, and provides a complete footer", () => {
    assert.ok(source.includes("function LandingRevealSection"));
    assert.ok(source.includes("public-landing-reveal"));
    assert.ok(source.includes("threshold: 0.05"));
    assert.ok(source.includes("setIsRevealed(entry.isIntersecting)"));
    assert.ok(source.includes("function PublicFooter"));
    assert.ok(source.includes("public-footer__navigation"));
    assert.match(styles, /\.public-site--landing \.public-landing-reveal\s*\{/);
    assert.match(styles, /\.public-site--landing \.public-landing-reveal\.is-revealed\s*\{/);
    assert.match(styles, /\.public-site--landing \.public-landing-reveal::after\s*\{/);
    assert.match(styles, /\.public-site--landing \.public-landing-hero::after\s*\{[\s\S]*?linear-gradient\(180deg/);
    assert.match(styles, /\.public-site--landing \.public-landing-products\s*\{[\s\S]*?margin-top:\s*calc\(-1 \* var\(--landing-hero-transition\)\)/);
    assert.match(styles, /\.public-site--landing \.public-landing-products-layout\s*\{[^}]*repeat\(3, minmax\(0, 1fr\)\)/);
    assert.ok(source.includes('className="public-landing-products-layout has-showroom-feature"'));
    assert.ok(source.includes('"/images/landing/showroom-fallback-v1.webp"'));
    assert.match(styles, /\.public-site--landing \.public-landing-products-layout\.has-showroom-feature\s*\{[^}]*grid-template-columns:/);
    assert.match(styles, /\.public-site--landing \.public-landing-product-card > a\s*\{[^}]*aspect-ratio:\s*4\s*\/\s*5/);
    assert.match(styles, /@media \(max-width: 800px\)[\s\S]*?\.public-site--landing \.public-landing-product-card > a\s*\{\s*aspect-ratio:\s*4\s*\/\s*3/);
    assert.match(vietnameseTranslations, /"navigationLabel": "Điều hướng chân trang"/);
    assert.match(englishTranslations, /"navigationLabel": "Footer navigation"/);
    assert.match(styles, /\.public-site\.public-site--landing:not\(\.public-site--viewer\) \.public-footer\s*\{[\s\S]*?background:\s*#171412/);
    assert.match(styles, /\.public-site--landing \.public-landing-product-card > div\s*\{[^}]*border-bottom:\s*0/);
    assert.match(styles, /@supports \(animation-timeline: view\)/);
    assert.match(styles, /\.public-site--landing \.public-landing-hero-search\s*\{[^}]*border:/);
    assert.match(styles, /\.public-site--landing \.public-brand\s*\{[^}]*font-size:/);
  });

  it("keeps the public header background full-width on desktop", () => {
    assert.match(
      styles,
      /\/\* Final public geometry overrides[\s\S]*?\.public-site--content \.public-header,\s*\.public-site--landing \.public-header\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*none;[^}]*border-bottom:\s*0;/,
    );
  });

  it("keeps landing controls compact and readable on mobile", () => {
    assert.match(styles, /\/\* Landing mobile interaction refinements \*\//);
    assert.match(styles, /\.public-site--landing \.public-landing-hero-index\s*\{[^}]*position:\s*static/);
    assert.match(styles, /\.public-site--landing \.public-landing-hero-search button\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
    assert.match(styles, /\.public-site--landing \.public-landing-hero__carousel-controls button\s*\{[^}]*background:\s*transparent/);
    assert.match(styles, /\.public-site--landing \.public-landing-journey-step__icon\s*\{[^}]*position:\s*absolute/);
    assert.match(styles, /\.public-site--landing \.public-footer__navigation\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
    assert.match(styles, /\.public-site--landing \.public-header \.language-switcher\s*\{[^}]*grid-column:\s*2/);
  });

  it("uses a single readable footer system across standard public screens", () => {
    assert.match(source, /function PublicFooter\(\)[\s\S]*?className="public-footer__heading"/);
    assert.match(styles, /\/\* Common public footer hierarchy \*\//);
    assert.match(styles, /\.public-site:not\(\.public-site--viewer\) \.public-footer\s*\{[^}]*background:\s*#171412/);
    assert.match(styles, /\.public-footer__heading\s*\{[^}]*text-transform:\s*none/);
    assert.match(styles, /\.public-site:not\(\.public-site--viewer\) \.public-footer__cta\s*\{[^}]*text-transform:\s*none/);
    assert.match(styles, /@media \(max-width: 640px\)[\s\S]*?\.public-footer__navigation a\s*\{[^}]*border:\s*0/);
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
