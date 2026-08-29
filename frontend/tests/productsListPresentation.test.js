import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dir = dirname(fileURLToPath(import.meta.url));
const read = (path) => readFileSync(join(__dir, path), "utf8");
const productsPage = read("../src/admin/ProductsPage.jsx");
const showroomsPage = read("../src/admin/ShowroomsPage.jsx");
const adminApp = read("../src/admin/AdminApp.jsx");
const adminCss = read("../src/admin/admin.css");
const toolbar = read("../src/admin/primitives/CatalogListToolbar.jsx");
const filterRow = read("../src/admin/primitives/CatalogFilterRow.jsx");
const tableFrame = read("../src/admin/primitives/CatalogTableFrame.jsx");

function ruleBlock(css, selector) {
  const open = css.indexOf(`${selector} {`);
  if (open === -1) return null;
  const close = css.indexOf("}", open);
  return css.slice(open, close + 1);
}

describe("Products and showrooms catalog presentation", () => {
  it("composes both routes from the shared catalog foundation", () => {
    for (const page of [productsPage, showroomsPage]) {
      assert.match(page, /<AdminListWorkspace/);
      assert.match(page, /<CatalogListToolbar/);
      assert.match(page, /<CatalogFilterRow/);
      assert.match(page, /<CatalogTableFrame/);
      assert.match(page, /<CatalogViewModeSwitch/);
      assert.match(page, /<CatalogTableLoadingRows columns=\{5\} \/>/);
      assert.match(page, /useCatalogListUrlState\(/);
      assert.match(page, /useCatalogPageBounds\(/);
      assert.match(page, /useAdminResourceList\(/);
      assert.match(page, /className="admin-catalog-empty-match"/);
    }
  });

  it("keeps resource-specific table columns and card metadata", () => {
    assert.match(productsPage, /admin-products-table__identity/);
    assert.match(productsPage, /<ProductPreview product=\{product\} \/>/);
    assert.match(productsPage, /<ProductModelReference product=\{product\} \/>/);
    assert.match(showroomsPage, /admin-showrooms-table__identity/);
    assert.match(showroomsPage, /<ShowroomPreview showroom=\{item\} \/>/);
    assert.match(showroomsPage, /<ShowroomSpaceReference showroom=\{item\} \/>/);
    assert.match(productsPage, /admin-list-card--missing-preview/);
    assert.match(showroomsPage, /admin-list-card--missing-preview/);
  });

  it("uses canonical shared geometry, filter controls, and button alignment", () => {
    assert.match(toolbar, /admin-catalog-toolbar/);
    assert.match(toolbar, /admin-list-catalog-context/);
    assert.match(toolbar, /admin-list-view-switcher__button/);
    assert.match(filterRow, /admin-catalog-filter-row/);
    assert.match(filterRow, /admin-catalog-filter-row__summary/);
    assert.match(tableFrame, /admin-catalog-table-frame/);
    assert.match(tableFrame, /admin-catalog-table__loading-row/);
    assert.match(ruleBlock(adminCss, ".admin-list-toolbar__filter-toggle") ?? "", /align-items:\s*center/);
    assert.match(adminCss, /\.admin-list-catalog-context\s*\{[^}]*height:\s*2rem/s);
    assert.match(ruleBlock(adminCss, ".admin-list-workspace") ?? "", /grid-template-rows:\s*auto\s+minmax\(0,\s*1fr\)/);
  });

  it("uses scoped cache and preloads only list shells", () => {
    assert.match(productsPage, /cacheScope = null/);
    assert.match(showroomsPage, /cacheScope = null/);
    assert.match(productsPage, /invalidateCache\(\)/);
    assert.match(showroomsPage, /invalidateCache\(\)/);
    assert.match(adminApp, /route\.kind === "products-list" && <ProductListPage adminApiKey=\{adminApiKey\} cacheScope=\{me\.user\.id\}/);
    assert.match(adminApp, /route\.kind === "showrooms-list" && <ShowroomsPage adminApiKey=\{adminApiKey\} cacheScope=\{me\.user\.id\}/);
    assert.match(adminApp, /Promise\.all\(\[loadProductListPage\(\), loadShowroomsPage\(\), loadEnvironmentListPage\(\), loadAssetListPage\(\)\]\)/);
  });

  it("retains intentional resource differences without retired toolbars", () => {
    assert.match(productsPage, /admin-products-missing-preview-action/);
    assert.match(showroomsPage, /admin-showrooms-missing-preview-action/);
    assert.match(productsPage, /key: "public-view"/);
    assert.match(productsPage, /admin-list-visual-editor/);
    assert.match(showroomsPage, /admin-list-visual-editor/);
    assert.doesNotMatch(productsPage, /admin-products-toolbar/);
    assert.doesNotMatch(showroomsPage, /admin-showrooms-toolbar/);
  });

  it("uses a focused recovery state when the initial product catalog request fails", () => {
    assert.match(productsPage, /const hasFatalListError = !initialLoading && listError && !hasLoadedResponse;/);
    assert.match(productsPage, /hasFatalListError \? \(/);
    assert.match(productsPage, /<ProductListFailure/);
    assert.match(productsPage, /function ProductListFailure\(\{ error, retrying, onRetry, retryLabel \}\)/);
    assert.match(adminCss, /\.admin-list-failure\s*\{[^}]*place-items:\s*center;/s);
    assert.match(adminCss, /\.admin-list-failure__card\s*\{[^}]*width:\s*min\(32rem,\s*100%\)/s);
  });
});
