import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

it("exposes Account from public chrome but leaves viewer chrome alone", () => {
  const source = readFileSync(new URL("../src/public/PublicWebsite.jsx", import.meta.url), "utf8");
  assert.match(source, /href="\/account\/login"/);
  assert.match(source, /<PublicAccountNav/);
  assert.match(source, /<Route path="products\/:id\/view" element={<ProductViewerRoute/);
  const viewerSource = source.slice(source.indexOf("function ViewerShell"), source.indexOf("function ProductViewerRoute"));
  assert.doesNotMatch(viewerSource, /<PublicAccountNav/);
});

it("uses document navigation when leaving the public router for account pages", () => {
  const source = readFileSync(new URL("../src/public/components/PublicAccountNav.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /from "react-router"/);
  assert.match(source, /href=\{item\.to\}/);
  assert.match(source, /href=\{privacyItem\.to\}/);
});

it("keeps account controls out of the centered public navigation", () => {
  const source = readFileSync(new URL("../src/public/PublicWebsite.jsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  assert.match(source, /className="public-header__actions"/);
  assert.match(styles, /\.public-header__actions \{[^}]*margin-left: auto/);
});

it("uses a signed-in avatar trigger and a structured account menu", () => {
  const source = readFileSync(new URL("../src/public/components/PublicAccountNav.jsx", import.meta.url), "utf8");
  const publicWebsite = readFileSync(new URL("../src/public/PublicWebsite.jsx", import.meta.url), "utf8");
  assert.match(source, /public-account-menu__avatar/);
  assert.match(source, /public-account-menu__identity/);
  assert.match(source, /public-account-menu__item-icon/);
  assert.match(source, /public-account-menu__preferences/);
  assert.match(source, /<LanguageSwitcher/);
  assert.match(source, /menuRef\.current\?\.contains\(event\.target\)/);
  assert.match(source, /document\.addEventListener\("pointerdown", closeWhenClickingOutside\)/);
  assert.match(source, /avatarInitials\(user\.displayName \|\| user\.email\)/);
  assert.doesNotMatch(publicWebsite, /<LanguageSwitcher\s*\/>/);
});
