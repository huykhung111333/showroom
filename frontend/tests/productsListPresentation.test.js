import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dir = dirname(fileURLToPath(import.meta.url));
const productsPage = readFileSync(join(__dir, "../src/admin/ProductsPage.jsx"), "utf8");
const adminCss = readFileSync(join(__dir, "../src/admin/admin.css"), "utf8");
const en = JSON.parse(readFileSync(join(__dir, "../src/i18n/locales/en/admin.json"), "utf8"));
const vi = JSON.parse(readFileSync(join(__dir, "../src/i18n/locales/vi/admin.json"), "utf8"));

function ruleBlock(css, selector) {
  const open = css.indexOf(`${selector} {`);
  if (open === -1) return null;
  const close = css.indexOf("}", open);
  return css.slice(open, close + 1);
}

describe("Products list presentation", () => {
  it("uses a compact, scoped layout instead of changing shared asset-table density", () => {
    assert.match(productsPage, /className="admin-list-page admin-products-list"/);
    assert.match(productsPage, /className="admin-assets-topbar admin-products-toolbar"/);
    assert.match(productsPage, /className="admin-products-footer"/);
    assert.match(productsPage, /className="admin-products-workspace"/);
    assert.match(productsPage, /tableClassName="admin-assets-table admin-products-table"/);

    const preview = ruleBlock(adminCss, ".admin-products-table .admin-assets-preview");
    assert.match(
      adminCss,
      /\.admin-products-table th,\s*\.admin-products-table td\s*\{[^}]*padding:\s*0\.25rem\s+0\.55rem/s,
    );
    assert.match(preview ?? "", /width:\s*2\.25rem/);
    assert.match(preview ?? "", /height:\s*2\.25rem/);
  });

  it("keeps technical identifiers out of the scanned list and places pagination only in a compact footer", () => {
    assert.doesNotMatch(productsPage, /<th>\{t\("products\.colId"\)\}<\/th>/);
    assert.doesNotMatch(productsPage, /<th>\{t\("products\.colPublicView"\)\}<\/th>/);
    assert.doesNotMatch(productsPage, /admin-products-id/);
    assert.doesNotMatch(productsPage, /className="admin-products-pagination"/);
    assert.match(productsPage, /className="admin-products-footer"/);
    assert.match(productsPage, /key: "public-view"/);
    assert.match(productsPage, /<td colSpan=\{6\}>/);
    assert.match(productsPage, /<ProductState product=\{product\} \/>/);
    assert.match(productsPage, /<ProductModelReference product=\{product\} \/>/);
    assert.match(productsPage, /<ProductUpdatedAt product=\{product\} \/>/);
    assert.match(productsPage, /className="admin-products-table__actions-header"/);
    assert.match(productsPage, /className="admin-products-table__header-label"/);
    assert.doesNotMatch(productsPage, /<ProductModelBadge product=\{product\} \/>/);
    assert.match(productsPage, /products\.openPublicView/);
    assert.match(productsPage, /products\.visualEditorShort/);
    assert.ok(en.products.visualEditorShort);
    assert.ok(vi.products.visualEditorShort);
  });

  it("keeps product columns stable when a sorted response contains different content lengths", () => {
    assert.match(productsPage, /<colgroup>\s*<col className="admin-products-table__preview"[\s\S]*?<\/colgroup>/);

    const table = ruleBlock(adminCss, ".admin-products-table");
    assert.match(table ?? "", /width:\s*100%/);
    assert.match(table ?? "", /table-layout:\s*fixed/);
    assert.match(ruleBlock(adminCss, ".admin-products-table__name") ?? "", /width:\s*28%/);
    assert.match(ruleBlock(adminCss, ".admin-products-table__model") ?? "", /width:\s*22%/);
    assert.match(ruleBlock(adminCss, ".admin-products-table__updated") ?? "", /width:\s*15%/);
    assert.match(ruleBlock(adminCss, ".admin-products-footer") ?? "", /height:\s*1\.625rem/);
    assert.match(
      ruleBlock(adminCss, ".admin-products-footer .admin-assets-button--icon") ?? "",
      /min-height:\s*1\.5rem/,
    );
    assert.match(ruleBlock(adminCss, ".admin-products-table thead th") ?? "", /color-mix/);
    assert.match(
      ruleBlock(adminCss, ".admin-products-table thead tr:first-child th") ?? "",
      /padding:\s*0/,
    );
    assert.match(ruleBlock(adminCss, ".admin-products-toolbar") ?? "", /grid-template-columns/);
    assert.match(
      ruleBlock(adminCss, ".admin-main:has(> .admin-products-list)") ?? "",
      /padding-bottom:\s*0/,
    );
    assert.match(
      ruleBlock(adminCss, ".admin-products-workspace") ?? "",
      /grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)/,
    );
    assert.match(
      ruleBlock(adminCss, ".admin-products-table__header-label") ?? "",
      /align-items:\s*center/,
    );
  });

  it("keeps an active product sort control compact inside its fixed column", () => {
    const sortControl = ruleBlock(adminCss, ".admin-products-table .admin-table-sort");
    assert.match(sortControl ?? "", /width:\s*100%/);
    assert.match(sortControl ?? "", /max-width:\s*100%/);
  });
});
