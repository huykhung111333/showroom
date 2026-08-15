import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dir = dirname(fileURLToPath(import.meta.url));
const adminCss = readFileSync(join(__dir, "../src/admin/admin.css"), "utf8");
const adminAppSource = readFileSync(join(__dir, "../src/admin/AdminApp.jsx"), "utf8");
const opsOverviewSource = readFileSync(join(__dir, "../src/admin/OpsOverviewPage.jsx"), "utf8");

describe("admin operations layout refinements", () => {
  it("keeps page context separate from the right-aligned utility controls", () => {
    assert.match(adminAppSource, /className="admin-topbar-context"[\s\S]*?<ShortcutHelp\s*\/>/);
    assert.match(adminAppSource, /const ADMIN_RELEASE = import\.meta\.env\.VITE_SENTRY_RELEASE\?\.trim\(\) \|\| "v0\.0\.0";/);
    assert.match(adminAppSource, /className="admin-topbar-version"[\s\S]*?<ThemeSwitcher\s*\/>/);
    assert.match(adminAppSource, /className="admin-topbar-utilities"[\s\S]*?<ThemeSwitcher\s*\/>[\s\S]*?<LanguageSwitcher\s*\/>/);
    assert.match(adminCss, /\.admin-topbar-context,\s*\.admin-topbar-utilities\s*\{[^}]*display:\s*flex;/s);
    assert.match(adminCss, /\.admin-topbar-utilities\s*\{[^}]*margin-left:\s*auto;/s);
    assert.match(adminCss, /\.admin-topbar-version\s*\{[^}]*font-family:\s*var\(--mono\);[^}]*font-variant-numeric:\s*tabular-nums;[^}]*white-space:\s*nowrap;/s);
  });

  it("aligns the sidebar brand boundary with the topbar", () => {
    assert.match(
      adminCss,
      /\.admin-sidebar-brand\s*\{[^}]*box-sizing:\s*border-box;[^}]*height:\s*var\(--adm-topbar-height\);[^}]*min-height:\s*var\(--adm-topbar-height\);[^}]*padding:\s*0\s+1rem;/s,
    );
    assert.match(
      adminCss,
      /\.admin-sidebar--rail:not\(\.admin-sidebar--peek\) \.admin-sidebar-brand\s*\{[^}]*justify-content:\s*center;[^}]*padding:\s*0;/s,
    );
  });

  it("uses stable triage regions and a compact severity summary", () => {
    assert.match(
      adminCss,
      /\.admin-ops-issue-group\s*\{[^}]*display:\s*flex;/s,
    );
    assert.match(opsOverviewSource, /className="admin-ops-issue-group__severity"><SeverityPill/);
    assert.match(adminCss, /\.admin-ops-issue-group__severity\s*\{[^}]*flex:\s*0\s+0\s+10rem;/s);
    assert.match(adminCss, /\.admin-ops-issue-group__copy\s*\{[^}]*flex:\s*1\s+1\s+auto;/s);
    assert.match(adminCss, /\.admin-ops-issue-group__meta\s*\{[^}]*flex:\s*0\s+0\s+5\.5rem;/s);
    assert.match(adminCss, /\.admin-ops-severity-summary\s*\{[^}]*display:\s*flex;[^}]*justify-content:\s*flex-start;/s);
    assert.match(
      adminCss,
      /\.admin-ops-severity-summary > div\s*\{[^}]*display:\s*inline-flex;[^}]*width:\s*fit-content;[^}]*flex:\s*0\s+0\s+auto;/s,
    );
    assert.match(adminCss, /\.admin-ops-severity\s*\{[^}]*width:\s*fit-content;[^}]*justify-self:\s*start;/s);
  });

  it("uses an 8px compact rhythm for dashboard panels and issue rows", () => {
    assert.match(adminCss, /\.admin-ops-dashboard\s*\{[^}]*gap:\s*0\.5rem;/s);
    assert.match(adminCss, /\.admin-ops-tabs-shell\s*\{[^}]*gap:\s*0\.5rem;/s);
    assert.match(adminCss, /\.admin-ops-panel\s*\{[^}]*padding:\s*0\.75rem;/s);
    assert.match(
      adminCss,
      /\.admin-ops-issue-group\s*\{[^}]*min-height:\s*3rem;[^}]*padding:\s*0\.25rem\s+0\.625rem\s*!important;/s,
    );
  });

  it("makes the total issue count and critical queue the visual priority", () => {
    assert.match(opsOverviewSource, /admin-ops-attention-total/);
    assert.match(opsOverviewSource, /admin-ops-attention-total--critical/);
    assert.match(opsOverviewSource, /admin-ops-severity-summary__item--\$\{severity\}/);
    assert.match(adminCss, /\.admin-ops-attention-total strong\s*\{[^}]*font-size:\s*2rem;/s);
    assert.match(
      adminCss,
      /\.admin-ops-severity-summary__item--critical\s*\{[^}]*border-color:\s*rgba\(var\(--adm-red-rgb\),\s*0\.58\);[^}]*background:\s*rgba\(var\(--adm-red-rgb\),\s*0\.14\);/s,
    );
    assert.match(adminCss, /\.admin-ops-attention-total--critical strong\s*\{[^}]*color:\s*var\(--adm-red-strong\);/s);
    assert.match(adminCss, /\.admin-ops-severity-summary__item--critical\s*\{[^}]*min-height:\s*2\.25rem\s*!important;/s);
    assert.match(adminCss, /\.admin-ops-issue-distribution\s*\{[^}]*background:\s*transparent;/s);
    assert.match(adminCss, /\.admin-ops-issue-distribution__bar\s*\{[^}]*height:\s*0\.375rem;/s);
  });
});
