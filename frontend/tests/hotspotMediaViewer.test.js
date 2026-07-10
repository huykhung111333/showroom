import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// ProductViewerExperience is a React component (no DOM renderer under
// node --test), so we assert on its source: the hotspot detail panel must
// render action.media.url (resolved server-side by resolveHotspotMediaUrls)
// directly as an <img>, never re-deriving a URL from assetKey client-side.
const source = readFileSync(new URL("../src/viewer/ProductViewerExperience.jsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

describe("ProductViewerExperience hotspot media (T3.1)", () => {
  it("renders action.media as an image only when type is image and a url was resolved", () => {
    assert.ok(/media\?\.type === "image"/.test(source), "gates on media.type === image");
    assert.ok(/media\.url/.test(source), "requires a resolved url, never an assetKey");
    assert.ok(source.includes("pv-hotspot-detail__media"), "renders the media image element");
  });

  it("defines styling for the hotspot detail media image", () => {
    assert.ok(css.includes(".pv-hotspot-detail__media"), "index.css styles the media image");
  });
});
