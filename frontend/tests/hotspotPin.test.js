import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

// HotspotPin is an R3F/drei component (no DOM renderer under node --test), so we
// assert on its source the way the waypoint marker tests do. Behavioural checks
// (blink, hover-grow, occlusion) live in the browser/e2e layer.
const pinUrl = new URL("../src/canvas/HotspotPin.jsx", import.meta.url);
const pinSource = existsSync(pinUrl) ? readFileSync(pinUrl, "utf8") : "";
const markerSource = readFileSync(new URL("../src/admin/editor/HotspotMarker.jsx", import.meta.url), "utf8");
const viewerSource = readFileSync(new URL("../src/viewer/ViewerHotspots.jsx", import.meta.url), "utf8");

describe("HotspotPin HTML marker", () => {
  it("renders through drei <Html> with occlusion instead of a manual raycast", () => {
    assert.ok(pinSource, "HotspotPin.jsx must exist");
    assert.ok(/from "@react-three\/drei"/.test(pinSource), "must import from @react-three/drei");
    assert.ok(/\bHtml\b/.test(pinSource), "must use the drei Html overlay");
    assert.ok(/\bocclude\b/.test(pinSource), "must pass occlude so pins hide behind geometry");
  });

  it("reuses the existing pulse-pin CSS (editor + viewer variants)", () => {
    assert.ok(pinSource.includes("pe-hotspot-pin"), "editor variant class");
    assert.ok(pinSource.includes("pv-hotspot-pin"), "viewer variant class");
    assert.ok(pinSource.includes("__core"), "renders the dot core");
    assert.ok(pinSource.includes("__pulse"), "renders the blinking pulse ring");
  });

  it("reflects active state and handles clicks", () => {
    assert.ok(pinSource.includes("is-active"), "active prop maps to the is-active class");
    assert.ok(/stopPropagation/.test(pinSource), "click must stop propagation to the canvas");
    assert.ok(/onClick/.test(pinSource), "must accept an onClick handler");
  });

  it("does not scale with distance (constant on-screen size)", () => {
    assert.ok(!/distanceFactor/.test(pinSource), "must not set distanceFactor so the pin stays a fixed pixel size");
  });
});

describe("HotspotPin adoption", () => {
  it("editor and viewer markers use HotspotPin, not the old 3D mesh pin", () => {
    assert.ok(markerSource.includes("HotspotPin"), "HotspotMarker must render HotspotPin");
    assert.ok(!markerSource.includes("HotspotPin3D"), "HotspotMarker must drop HotspotPin3D");
    assert.ok(viewerSource.includes("HotspotPin"), "ViewerHotspots must render HotspotPin");
    assert.ok(!viewerSource.includes("HotspotPin3D"), "ViewerHotspots must drop HotspotPin3D");
  });

  it("the old HotspotPin3D module is removed", () => {
    assert.ok(!existsSync(new URL("../src/canvas/HotspotPin3D.jsx", import.meta.url)), "HotspotPin3D.jsx must be deleted");
  });
});
