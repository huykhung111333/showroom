import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { getAssetDisplayParts } from "../src/admin/assetListPresentation.js";

const __dir = dirname(fileURLToPath(import.meta.url));
const assetPages = readFileSync(join(__dir, "../src/admin/AssetPages.jsx"), "utf8");
const adminCss = readFileSync(join(__dir, "../src/admin/admin.css"), "utf8");
const en = JSON.parse(readFileSync(join(__dir, "../src/i18n/locales/en/admin.json"), "utf8"));
const vi = JSON.parse(readFileSync(join(__dir, "../src/i18n/locales/vi/admin.json"), "utf8"));

describe("Asset list presentation", () => {
  it("uses a filename fallback without repeating the full storage key", () => {
    assert.deepEqual(
      getAssetDisplayParts({ key: "environments/studio_small_09_2k.hdr", metadata: {} }),
      { name: "studio_small_09_2k.hdr", path: "environments/studio_small_09_2k.hdr" },
    );
    assert.deepEqual(
      getAssetDisplayParts({ key: "models/chair.glb", metadata: { name: "Chair model" } }),
      { name: "Chair model", path: "models/chair.glb" },
    );
  });

  it("combines preview image and status into one table column", () => {
    assert.match(assetPages, /tableClassName="admin-assets-table admin-assets-catalog-table"/);
    assert.doesNotMatch(assetPages, /<th>\{t\("assets\.colImage"\)\}<\/th>/);
    assert.match(assetPages, /<th>\{t\("assets\.colPreview"\)\}<\/th>/);
    assert.equal(en.assets.colPreview, "Preview");
    assert.equal(vi.assets.colPreview, "Xem trước");
    assert.match(
      assetPages,
      /className="admin-assets-preview-cell"[\s\S]*?<AssetImageState asset=\{asset\} hideEmptyStateLabel \/>[\s\S]*?<PreviewStatusBadge asset=\{asset\} compact \/>/,
    );
    assert.match(assetPages, /admin-assets-preview-badge--compact/);
  });

  it("keeps record rows neutral instead of tinting them by asset kind", () => {
    assert.doesNotMatch(assetPages, /admin-assets-row--\$\{/);
    assert.doesNotMatch(adminCss, /\.admin-assets-row--(?:model|hdr|image)/);
  });

  it("labels search, validation filters, and row validation actions precisely", () => {
    assert.match(assetPages, /aria-label=\{t\("assets\.searchLabel"\)\}/);
    assert.match(assetPages, /assets\.validatedFilter\.all/);
    assert.match(assetPages, /assets\.validateAssetNamed/);
    assert.equal(en.assets.validatedFilter.all, "All");
    assert.equal(vi.assets.validatedFilter.all, "Tất cả");
    assert.ok(en.assets.searchLabel);
    assert.ok(vi.assets.searchLabel);
  });

  it("reserves badges for state and renders file facts as plain text", () => {
    assert.match(assetPages, /className="admin-assets-file-size"/);
    assert.match(assetPages, /className="admin-assets-file-mime"/);
    assert.match(assetPages, /className="admin-assets-validation-date"/);
    assert.match(adminCss, /\.admin-assets-catalog-table \.admin-assets-preview\s*\{[^}]*width:\s*3rem;[^}]*height:\s*3rem;/s);
  });
});
