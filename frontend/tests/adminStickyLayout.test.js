import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dir = dirname(fileURLToPath(import.meta.url));
const adminCss = readFileSync(join(__dir, "../src/admin/admin.css"), "utf8");
const globalCss = readFileSync(join(__dir, "../src/index.css"), "utf8");
const accountPagesSource = readFileSync(join(__dir, "../src/admin/AccountPages.jsx"), "utf8");
const adminAppSource = readFileSync(join(__dir, "../src/admin/AdminApp.jsx"), "utf8");
const auditPageSource = readFileSync(join(__dir, "../src/admin/AuditPage.jsx"), "utf8");

function ruleBlock(css, selector) {
  const open = css.indexOf(`${selector} {`);
  if (open === -1) return null;
  const close = css.indexOf("}", open);
  return css.slice(open, close + 1);
}

describe("admin list sticky controls", () => {
  it("positions shared list toolbars below the persistent app topbar", () => {
    const appTopbar = ruleBlock(adminCss, ".admin-topbar");
    const listToolbar = ruleBlock(adminCss, ".admin-assets-topbar");

    assert.match(globalCss, /--adm-topbar-height:\s*52px/, "app topbar height must be a shared layout token");
    assert.match(appTopbar, /height:\s*var\(--adm-topbar-height\)/, "app topbar must consume the shared height token");
    assert.match(appTopbar, /box-sizing:\s*border-box/, "app topbar border must be included in the shared height token");
    assert.match(listToolbar, /position:\s*sticky/, "list toolbar must remain available while the admin content scrolls");
    assert.match(
      listToolbar,
      /top:\s*0[;\s]/,
      "list toolbar sticks flush to the app topbar (top: 0 in the main scrollport's own coordinates, not the app topbar's height added again)",
    );
  });

  it("layers sticky list toolbars above sticky table headers", () => {
    const listToolbar = ruleBlock(adminCss, ".admin-assets-topbar");
    const assetTableHeader = ruleBlock(adminCss, ".admin-assets-table thead th");
    const auditTableHeader = ruleBlock(adminCss, ".admin-audit-table thead th");

    assert.match(
      listToolbar,
      /z-index:\s*calc\(var\(--adm-z-raised\)\s*\+\s*1\)/,
      "the toolbar must remain above table headers while the results scroll",
    );
    for (const header of [assetTableHeader, auditTableHeader]) {
      assert.match(header, /z-index:\s*var\(--adm-z-raised\)/);
    }
  });

  it("removes .admin-main's top padding so the sticky toolbar can reach top: 0, and restores that space as margin for routes without one", () => {
    const main = ruleBlock(adminCss, ".admin-main");

    assert.match(
      main,
      /padding:\s*0\s+1\.4rem\s+1\.25rem/,
      "main must carry no top padding — position: sticky cannot cross a scrolling ancestor's own padding even with negative offsets, so the only way for .admin-assets-topbar to sit flush against the app topbar is for that padding to not exist",
    );
    assert.match(
      adminCss,
      /\.admin-main\s*>\s*\.admin-card,\s*\.admin-main\s*>\s*\.admin-ops,\s*\.admin-main\s*>\s*\.admin-route-loading\s*\{[^}]*margin-top:\s*1\.25rem/,
      "routes without their own sticky topbar (.admin-card, .admin-ops, .admin-route-loading) must restore the removed top padding as margin so they don't render flush against the app topbar too",
    );
  });

  it("locks the admin document to the viewport and scrolls only the app content", () => {
    const shell = ruleBlock(adminCss, ".admin-shell");
    const content = ruleBlock(adminCss, ".admin-content");
    const main = ruleBlock(adminCss, ".admin-main");

    assert.match(shell, /height:\s*100dvh/, "the shell must fit exactly inside the browser viewport");
    assert.match(shell, /overflow:\s*hidden/, "the shell must not create a document scrollbar");
    assert.match(content, /min-height:\s*0/, "the flex content column must be allowed to shrink inside the shell");
    assert.match(content, /overflow:\s*hidden/, "overflow must be delegated to the main content region");
    assert.match(main, /flex:\s*1/, "main must consume only the space below the app topbar");
    assert.match(main, /min-height:\s*0/, "main must remain shrinkable as a flex child");
    assert.match(main, /overflow-y:\s*auto/, "long admin pages must remain keyboard and pointer scrollable");
    assert.match(main, /scrollbar-width:\s*none/, "the internal main scrollport must not show a native browser scrollbar");
    assert.match(adminCss, /\.admin-main::-webkit-scrollbar\s*\{[^}]*display:\s*none/s);
    assert.match(
      adminAppSource,
      /document\.documentElement\.style\.overflow\s*=\s*["']hidden["']/,
      "the browser document itself must be locked while the admin app is mounted",
    );
    assert.match(
      adminAppSource,
      /document\.documentElement\.style\.scrollbarGutter\s*=\s*["']auto["']/,
      "admin must remove the document's globally reserved scrollbar gutter",
    );
  });

  it("keeps error notices compact above full-viewport resource workspaces", () => {
    const viewportList = ruleBlock(adminCss, ".admin-list-page.admin-list-page--viewport:not(.admin-audit-page)");
    const viewportWorkspace = ruleBlock(adminCss, ".admin-list-page--viewport > .admin-list-workspace");

    assert.match(viewportList, /display:\s*flex/, "viewport list shells must stack notices above the workspace");
    assert.match(viewportList, /flex-direction:\s*column/);
    assert.match(viewportWorkspace, /flex:\s*1/, "the workspace must take only the height left after notices");
    assert.match(viewportWorkspace, /min-height:\s*0/, "the workspace must stay shrinkable beside an error notice");
  });

  it("keeps Audit filters outside its independently scrolling table", () => {
    const auditPage = ruleBlock(adminCss, ".admin-audit-page");
    const auditTable = ruleBlock(adminCss, ".admin-audit-table-wrapper");

    assert.match(auditPage, /grid-template-rows:\s*auto auto minmax\(0,\s*1fr\)/);
    assert.match(auditPage, /overflow:\s*hidden/);
    assert.match(auditTable, /overflow:\s*auto/);
  });

  it("keeps audit rows compact and opens metadata in the shared accessible modal", () => {
    assert.match(
      auditPageSource,
      /import\s*\{[^}]*Modal[^}]*\}\s*from\s*["']\.\/AdminCommon["']/,
      "audit metadata details must use the shared Admin modal primitive",
    );
    assert.match(auditPageSource, /<caption className="sr-only">/, "the audit table needs a screen-reader caption");
    assert.match(auditPageSource, /<fieldset className="admin-assets-filters admin-audit-filters">/);
    assert.match(auditPageSource, /<legend className="sr-only">/);
    assert.match(auditPageSource, /aria-live="polite"/, "async range/loading changes must be announced");
    assert.match(auditPageSource, /aria-haspopup="dialog"/, "metadata triggers must expose the dialog interaction");
    assert.doesNotMatch(
      auditPageSource,
      /function MetadataCell[\s\S]*?<pre\b/,
      "expanded JSON must not render inside a data row",
    );
    assert.match(
      adminCss,
      /\.admin-audit-metadata-trigger\s*\{[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis[^}]*white-space:\s*nowrap/s,
      "metadata previews must stay on one line",
    );
  });

  it("clips long audit request IDs inside their own table column", () => {
    const requestId = ruleBlock(adminCss, ".admin-audit-request");

    assert.match(requestId, /display:\s*block/, "inline code cannot enforce cell overflow bounds");
    assert.match(requestId, /width:\s*100%/);
    assert.match(requestId, /max-width:\s*100%/);
    assert.match(requestId, /box-sizing:\s*border-box/);
  });

  it("keeps each account list's status filter and create action inside its sticky toolbar", () => {
    assert.equal(
      accountPagesSource.match(/admin-account-toolbar__status/g)?.length,
      2,
      "Organizations and Users must each render one inline status filter",
    );
    assert.equal(
      accountPagesSource.match(/admin-account-toolbar__create/g)?.length,
      2,
      "Organizations and Users must each render one create action in the toolbar",
    );
    assert.doesNotMatch(
      accountPagesSource,
      /className="admin-assets-filters"/,
      "single account status filters must not remain in a separate non-sticky panel",
    );
  });

  it("aligns account actions to the right edge and themes the shared admin select primitive", () => {
    const createAction = ruleBlock(adminCss, ".admin-account-toolbar__create");

    assert.match(
      createAction,
      /margin-left:\s*auto/,
      "the primary create action must occupy the toolbar's right action edge",
    );
    assert.equal(
      accountPagesSource.match(/className="admin-account-row-actions-cell"/g)?.length,
      2,
      "Organizations and Users must preserve table-cell layout for their action columns",
    );
    assert.equal(
      accountPagesSource.match(/className="admin-row-actions admin-row-actions--icon"/g)?.length,
      2,
      "record action groups must render inside their table cells",
    );
    assert.match(
      adminCss,
      /\.admin-account-row-actions-cell\s*\{[^}]*text-align:\s*right/s,
      "account action cells must share a right-aligned column contract",
    );
    assert.match(
      adminCss,
      /\.admin-card select,\s*\.admin-dialog select,\s*\.admin-select\s*\{[^}]*color:\s*var\(--adm-text\)[^}]*background:\s*var\(--adm-bg\)/s,
      "admin-select must use the shared themed form-control primitive",
    );
    assert.match(adminCss, /:root\[data-admin-theme="dark"\] \.admin-select\s*\{[^}]*color-scheme:\s*dark/s);
    assert.match(adminCss, /:root\[data-admin-theme="light"\] \.admin-select\s*\{[^}]*color-scheme:\s*light/s);
  });

  it("keeps account navigation and list loading layout-stable", () => {
    assert.match(
      adminAppSource,
      /import\s*\{\s*OrganizationsPage,\s*UsersPage\s*\}\s*from\s*["']\.\/AccountPages(?:\.jsx)?["']/,
      "account routes that share one module must not suspend independently during navigation",
    );
    assert.doesNotMatch(
      adminAppSource,
      /(?:OrganizationsPage|UsersPage)\s+key=\{routeKey\}/,
      "account lists must not be force-remounted for URL state changes",
    );
    assert.match(
      adminAppSource,
      /function AccountRoutePages[\s\S]*?<OrganizationsPage[\s\S]*?<UsersPage/,
      "account destinations must stay mounted together so switching does not refetch and rebuild the view",
    );
    assert.doesNotMatch(
      adminAppSource,
      /(?:ProductListPage|ShowroomsPage|EnvironmentListPage|AuditPage|PublishReviewsPage)\s+key=\{routeKey\}/,
      "URL-driven list pages must update in place instead of remounting on every query change",
    );
    assert.match(
      adminAppSource,
      /function AdminRouteLoading[\s\S]*?<ListLoadingState\b/,
      "lazy routes must reserve content space instead of collapsing to a text line",
    );
    assert.equal(
      accountPagesSource.match(/<ListLoadingState\b/g)?.length,
      2,
      "both account lists must reserve their table region while data loads",
    );
    assert.match(globalCss, /html\s*\{[^}]*scrollbar-gutter:\s*stable/s, "document scrollbar space must stay stable");
  });
});
