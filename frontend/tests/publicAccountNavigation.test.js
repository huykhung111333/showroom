import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

it("exposes Account from public chrome but leaves viewer chrome alone", () => {
  const source = readFileSync(new URL("../src/public/PublicWebsite.jsx", import.meta.url), "utf8");
  assert.match(source, /to="\/account\/login"/);
  assert.match(source, /<PublicAccountNav/);
  assert.match(source, /<Route path="products\/:id\/view" element={<ProductViewerRoute/);
  const viewerSource = source.slice(source.indexOf("function ViewerShell"), source.indexOf("function ProductViewerRoute"));
  assert.doesNotMatch(viewerSource, /<PublicAccountNav/);
});
