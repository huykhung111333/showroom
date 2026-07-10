import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

// HotspotForm is a React component (no DOM renderer under node --test), so we
// assert on its source plus the i18n keys it now depends on. The previous form
// buried the camera-transition settings (preset + duration) under a mislabeled
// "Anchor" <details>; they must live in their own "Camera transition" group and
// gain an easing control, while "Anchor" keeps only read-only anchor data.
const formSource = readFileSync(new URL("../src/admin/editor/HotspotForm.jsx", import.meta.url), "utf8");
const en = JSON.parse(readFileSync(new URL("../src/i18n/locales/en/editor.json", import.meta.url), "utf8"));
const vi = JSON.parse(readFileSync(new URL("../src/i18n/locales/vi/editor.json", import.meta.url), "utf8"));

describe("HotspotForm camera-transition grouping", () => {
  it("has a dedicated Camera transition group, separate from Anchor", () => {
    assert.ok(formSource.includes("hotspotForm.cameraTransition"), "must render a Camera transition group title");
    // The preset + duration controls must no longer sit inside the anchor
    // <details>; the transition group owns them now.
    const anchorIdx = formSource.indexOf('summary>{t("hotspotForm.anchor")}');
    const moveIdx = formSource.indexOf('t("hotspotForm.move")');
    assert.ok(moveIdx !== -1 && anchorIdx !== -1, "both markers exist");
    assert.ok(moveIdx < anchorIdx, "transition preset must appear before (outside) the Anchor details");
  });

  it("adds an easing control wired to focus.easingId", () => {
    assert.ok(formSource.includes("hotspotForm.easing"), "renders an easing row label");
    assert.ok(/easingId:/.test(formSource), "writes easingId through updateFocus");
    assert.ok(formSource.includes("EASINGS"), "defines the easing option list");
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
