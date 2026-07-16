import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// HotspotForm is a React component (no DOM renderer under node --test), so we
// assert on its source plus the i18n keys it now depends on. The previous form
// buried the camera-transition settings (preset + duration) under a mislabeled
// "Anchor" <details>; they must live in their own "Camera transition" group and
// gain an easing control. The UX audit now places that group and the read-only
// Anchor group together under one clearly labelled Advanced disclosure.
const formSource = readFileSync(new URL("../src/admin/editor/HotspotForm.jsx", import.meta.url), "utf8");
const en = JSON.parse(readFileSync(new URL("../src/i18n/locales/en/editor.json", import.meta.url), "utf8"));
const vi = JSON.parse(readFileSync(new URL("../src/i18n/locales/vi/editor.json", import.meta.url), "utf8"));

describe("HotspotForm camera-transition grouping", () => {
  it("has a dedicated Camera transition group, separate from Anchor", () => {
    assert.ok(formSource.includes("hotspotForm.cameraTransition"), "must render a Camera transition group title");
    assert.ok(formSource.includes('summary>{t("hotspotForm.advanced")}'), "advanced disclosure must be explicit");
    const anchorIdx = formSource.indexOf('HotspotGroup title={t("hotspotForm.anchor")}');
    const moveIdx = formSource.indexOf('t("hotspotForm.move")');
    assert.ok(moveIdx !== -1 && anchorIdx !== -1, "both markers exist");
    assert.ok(moveIdx < anchorIdx, "transition preset must remain in its own group before Anchor data");
  });

  it("adds an easing control wired to focus.easingId", () => {
    assert.ok(formSource.includes("hotspotForm.easing"), "renders an easing row label");
    assert.ok(/easingId:/.test(formSource), "writes easingId through updateFocus");
    assert.ok(formSource.includes("EASINGS"), "defines the easing option list");
  });
});

describe("HotspotForm marker-style editor", () => {
  it("has a marker style group that writes marker.style", () => {
    assert.ok(formSource.includes("hotspotForm.markerStyle"), "renders a Marker style group");
    assert.ok(/marker:\s*\{[^}]*style/s.test(formSource) || formSource.includes("updateStyle"), "writes through marker.style");
  });

  it("exposes colour, size and idle-animation controls", () => {
    assert.ok(formSource.includes("hotspotForm.styleColor"), "colour control");
    assert.ok(formSource.includes("hotspotForm.styleSize"), "size control");
    assert.ok(formSource.includes("hotspotForm.styleAnimation"), "idle-animation control");
  });

  it("defines the style labels in both locales", () => {
    for (const dict of [en, vi]) {
      assert.equal(typeof dict.hotspotForm.markerStyle, "string");
      assert.equal(typeof dict.hotspotForm.styleColor, "string");
      assert.equal(typeof dict.hotspotForm.styleSize, "string");
      assert.equal(typeof dict.hotspotForm.styleAnimation, "string");
    }
  });
});

describe("HotspotForm media (T3.1)", () => {
  it("has a media group that reads/writes action.media via a safe assetKey", () => {
    assert.ok(formSource.includes("hotspotForm.media"), "renders a Media group");
    assert.ok(formSource.includes("HotspotMediaField"), "delegates to the media field component");
    assert.ok(/media:\s*\{/.test(formSource), "normalizeAction defines a media shape");
    assert.ok(formSource.includes("updateMedia"), "writes through updateMedia");
  });

  it("only shows the media group for panel/callout actions", () => {
    assert.ok(
      /action\.type === "show_panel" \|\| action\.type === "show_callout"[\s\S]{0,120}HotspotMediaField/.test(formSource),
      "media group must be gated on show_panel/show_callout",
    );
  });

  it("picks images from the existing asset library (loadAdminAssets), never free-typed URLs", () => {
    assert.ok(formSource.includes("loadAdminAssets"), "reuses the admin asset library API");
    assert.ok(formSource.includes('kind: "IMAGE"'), "restricts the picker to IMAGE assets");
  });

  it("filters the media picker to purpose tags relevant to hotspot media", () => {
    assert.ok(
      formSource.includes('tags: ["HOTSPOT_MEDIA", "CAPTURE", "PRODUCT_GALLERY"]'),
      "hotspot media picker must scope the asset library by purpose tag, not the whole IMAGE pool",
    );
  });

  it("defines the media labels in both locales", () => {
    for (const dict of [en, vi]) {
      assert.equal(typeof dict.hotspotForm.media, "string");
      assert.equal(typeof dict.hotspotForm.mediaChoose, "string");
      assert.equal(typeof dict.hotspotForm.mediaClear, "string");
      assert.equal(typeof dict.hotspotForm.mediaAlt, "string");
    }
  });
});

describe("HotspotForm richBody (T3.2)", () => {
  it("has a rich content group backed by the allowlist parser, writing through updateRichBody", () => {
    assert.ok(formSource.includes("hotspotForm.richBody"), "renders a rich content group");
    assert.ok(formSource.includes("updateRichBody"), "writes through updateRichBody");
    assert.ok(formSource.includes("RichBodyText"), "live preview uses the allowlist renderer");
    assert.ok(!/dangerouslySetInnerHTML/.test(formSource), "must never use dangerouslySetInnerHTML");
  });

  it("only shows the rich content group for panel/callout actions", () => {
    assert.ok(
      /action\.type === "show_panel" \|\| action\.type === "show_callout"[\s\S]{0,400}hotspotForm\.richBody/.test(formSource),
      "rich content group must be gated on show_panel/show_callout",
    );
  });

  it("defines the richBody labels in both locales", () => {
    for (const dict of [en, vi]) {
      assert.equal(typeof dict.hotspotForm.richBody, "string");
      assert.equal(typeof dict.hotspotForm.richBodyLabel, "string");
      assert.equal(typeof dict.hotspotForm.richBodyHint, "string");
    }
  });
});

describe("HotspotForm layer assignment (T3.3)", () => {
  it("has a Layer input backed by a datalist of existing layerIds, wired to layerId", () => {
    assert.ok(formSource.includes("hotspotForm.layer"), "renders a Layer field label");
    assert.ok(formSource.includes("listHotspotLayers"), "derives existing layer names from the draft's hotspots");
    assert.ok(formSource.includes("updateLayer"), "writes through updateLayer");
    assert.ok(/layerId:\s*trimmed \|\| null/.test(formSource), "clears layerId to null instead of an empty string");
  });

  it("defines the layer labels in both locales", () => {
    for (const dict of [en, vi]) {
      assert.equal(typeof dict.hotspotForm.layer, "string");
      assert.equal(typeof dict.hotspotForm.layerPlaceholder, "string");
    }
  });
});

describe("HotspotForm advanced visibilityRule (T3.4)", () => {
  it("has a Visibility group with a mode select writing through updateVisibilityRule", () => {
    assert.ok(formSource.includes("hotspotForm.visibility"), "renders a Visibility group");
    assert.ok(formSource.includes("hotspotForm.visibilityMode"), "renders a mode select label");
    assert.ok(formSource.includes("updateVisibilityRule"), "writes through updateVisibilityRule");
    assert.ok(formSource.includes("VISIBILITY_MODES"), "defines the visibility mode option list");
  });

  it("shows variant, tour_step, and distance sub-controls gated on the selected mode", () => {
    assert.ok(/visibilityRule\.mode === "variant"/.test(formSource));
    assert.ok(/visibilityRule\.mode === "tour_step"/.test(formSource));
    assert.ok(/visibilityRule\.mode === "distance"/.test(formSource));
    assert.ok(formSource.includes("hotspotForm.maxDistance"), "distance mode exposes a maxDistance control");
  });

  it("defines the visibility labels in both locales, including all four mode names", () => {
    for (const dict of [en, vi]) {
      assert.equal(typeof dict.hotspotForm.visibility, "string");
      assert.equal(typeof dict.hotspotForm.visibilityMode, "string");
      for (const key of ["always", "variant", "tourStep", "distance"]) {
        assert.equal(typeof dict.hotspotForm.visibilityModes?.[key], "string", `missing visibilityModes.${key}`);
      }
      assert.equal(typeof dict.hotspotForm.maxDistance, "string");
    }
  });
});

describe("editor i18n has the new transition labels in both locales", () => {
  for (const [name, dict] of [["en", en], ["vi", vi]]) {
    it(`${name} defines cameraTransition, easing, and all easing options`, () => {
      const f = dict.hotspotForm;
      assert.equal(typeof f.cameraTransition, "string");
      assert.equal(typeof f.easing, "string");
      for (const key of ["smooth", "easeOut", "linear", "back"]) {
        assert.equal(typeof f.easings?.[key], "string", `${name} missing easings.${key}`);
      }
    });
  }
});
