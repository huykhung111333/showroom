import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dir = dirname(fileURLToPath(import.meta.url));
const adminCss = readFileSync(join(__dir, "../src/admin/admin.css"), "utf8");
const pageHeaderSource = readFileSync(join(__dir, "../src/admin/primitives/PageHeader.jsx"), "utf8");
const overviewSource = readFileSync(join(__dir, "../src/admin/OpsOverviewPage.jsx"), "utf8");
const visualsSource = readFileSync(join(__dir, "../src/admin/OpsOverviewVisuals.jsx"), "utf8");
const adminAppSource = readFileSync(join(__dir, "../src/admin/AdminApp.jsx"), "utf8");

describe("ops overview control-room layout", () => {
  it("uses one semantic page heading and accessible URL-backed dashboard tabs", () => {
    assert.match(pageHeaderSource, /<h1 className="admin-page-header__title">/);
    assert.match(adminAppSource, /route\.kind === "ops-overview"[\s\S]*?<span className="admin-topbar-title">/);
    assert.match(overviewSource, /role="tablist"/);
    assert.match(overviewSource, /role="tabpanel"/);
    assert.match(overviewSource, /normalizeOpsOverviewView/);
    assert.match(overviewSource, /data-ops-tab/);
    assert.match(adminAppSource, /<OpsOverviewPage adminApiKey=\{adminApiKey\} search=\{location\.search\}/);
    assert.doesNotMatch(overviewSource, /className="admin-ops-dashboard"/);
  });

  it("does not force empty issue panels to retain dead vertical space", () => {
    assert.doesNotMatch(adminCss, /\.admin-ops-panel--wide\s*\{[^}]*min-height/s);
    assert.match(
      adminCss,
      /\.admin-ops-tab-panel\s*\{[^}]*min-width:\s*0;/s,
      "the active tab panel should remain naturally sized without a forced viewport height",
    );
  });

  it("compacts resource status and notes into horizontal bands on wide screens", () => {
    assert.match(
      adminCss,
      /@media \(min-width: 1440px\)[\s\S]*?\.admin-ops-health-grid\s*\{[^}]*grid-template-columns:\s*repeat\(4,/s,
    );
    assert.match(
      adminCss,
      /@media \(min-width: 1200px\)[\s\S]*?\.admin-ops-health-notes\s*\{[^}]*grid-template-columns:\s*repeat\(2,/s,
    );
  });

  it("groups overview status metadata into a compact responsive control rail", () => {
    assert.match(
      adminCss,
      /@media \(min-width: 1200px\)[\s\S]*?\.admin-ops > \.admin-page-header\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/s,
      "wide overview headers should reserve a stable column for operational controls",
    );
    assert.match(
      adminCss,
      /\.admin-ops-header__meta\s*\{[^}]*display:\s*flex;[^}]*align-items:\s*center;[^}]*justify-content:\s*flex-end;/s,
      "status and update time should share one compact horizontal metadata rail",
    );
    assert.match(
      adminCss,
      /\.admin-ops \.admin-page-header__actions\s*\{[^}]*border-inline-start:\s*1px solid var\(--adm-border\);/s,
      "the control rail should be visually separated from the page title",
    );
    assert.match(
      adminCss,
      /@media \(max-width: 1199px\)[\s\S]*?\.admin-ops \.admin-page-header__actions\s*\{[^}]*border-inline-start:\s*0;/s,
      "the divider must disappear when controls wrap below the title",
    );
    assert.match(
      adminCss,
      /\.admin-ops \.admin-page-header__actions > \.admin-assets-button \.admin-assets-button__label\s*\{[^}]*display:\s*inline;/s,
      "the overview refresh label must remain visible when generic asset-toolbar CSS hides labels",
    );
    assert.match(
      adminCss,
      /\.admin-ops \.admin-page-header__actions > \.admin-assets-button\s*\{[^}]*display:\s*inline-flex;[^}]*align-items:\s*center;[^}]*gap:\s*0\.5rem;/s,
      "the refresh icon and localized label should have an explicit, stable inline layout",
    );
    assert.match(
      adminCss,
      /\.admin-ops \.admin-page-header__actions\s*\{[^}]*align-items:\s*center;/s,
      "the status rail and refresh button should share a centered control baseline",
    );
    assert.match(
      adminCss,
      /\.admin-ops-system-status\s*\{[^}]*box-sizing:\s*border-box;[^}]*height:\s*2\.25rem;/s,
      "the status pill should have a compact fixed control height",
    );
    assert.match(
      adminCss,
      /\.admin-ops \.admin-page-header__actions > \.admin-assets-button\s*\{[^}]*height:\s*2\.25rem;[^}]*min-height:\s*2\.25rem;/s,
      "the refresh button should match the status pill height",
    );
  });

  it("defines paired theme surfaces and the desktop layout breakpoint", () => {
    assert.match(adminCss, /:root\[data-admin-theme="dark"\][^{]*\{[^}]*--adm-ops-hero:/s);
    assert.match(adminCss, /:root\[data-admin-theme="light"\][^{]*\{[^}]*--adm-ops-hero:/s);
    assert.match(adminCss, /@media \(min-width: 1200px\)[\s\S]*\.admin-ops-insights/);
    assert.match(adminCss, /@media \(max-width: 1199px\)[\s\S]*\.admin-ops-summary/);
  });

  it("uses lightweight native visuals and a dedicated executive insight row", () => {
    assert.match(overviewSource, /className="admin-ops-insights"/);
    assert.match(overviewSource, /<OperationsPulse/);
    assert.match(overviewSource, /<ReadinessGauge/);
    assert.match(overviewSource, /<AssetComposition/);
    assert.match(overviewSource, /<VisualAssetsPanel/);
    assert.match(visualsSource, /<svg/);
    assert.match(visualsSource, /role="img"/);
    assert.doesNotMatch(visualsSource, /recharts|chart\.js|d3|apexcharts/i);
    assert.match(adminCss, /\.admin-ops-pulse-chart > svg\s*\{/);
    assert.doesNotMatch(adminCss, /\.admin-ops-pulse-chart svg\s*\{/);
    assert.match(
      adminCss,
      /\.admin-ops-insights\s*\{[^}]*align-items:\s*start;/s,
      "insight panels should keep their natural height instead of creating dead space",
    );
    assert.match(
      adminCss,
      /@media \(min-width: 1200px\)[\s\S]*?\.admin-ops-insights\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*2fr\)\s+minmax\(18rem,\s*1fr\);/s,
    );
  });
});
