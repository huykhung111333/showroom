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
const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

function ruleBlock(selector) {
  const open = css.indexOf(`${selector} {`);
  if (open === -1) return null;
  const close = css.indexOf("}", open);
  return css.slice(open, close + 1);
}

describe("HotspotPin HTML marker", () => {
  it("renders through drei <Html> and occludes via a manual epsilon-guarded raycast", () => {
    assert.ok(pinSource, "HotspotPin.jsx must exist");
    assert.ok(/from "@react-three\/drei"/.test(pinSource), "must import from @react-three/drei");
    assert.ok(/\bHtml\b/.test(pinSource), "must use the drei Html overlay");
    assert.ok(!/<Html[^>]*\bocclude\b/.test(pinSource), "must not use drei's zero-tolerance occlude prop (self-occlusion false positives on curved geometry)");
    assert.ok(/\bRaycaster\b/.test(pinSource), "must raycast manually against the scene");
    assert.ok(pinSource.includes("isBlockingHit"), "must use the shared epsilon-guarded occlusion check");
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

  it("stays below editor overlays and loading surfaces", () => {
    assert.match(pinSource, /<Html\s+position=\{position\}\s+center\s+zIndexRange=\{\[9, 0\]\}/, "HTML markers must not use drei's high default z-index range");
  });

  it("centers numbered marker content without line-height offsets", () => {
    const block = ruleBlock(".pv-hotspot-pin.is-shape-numbered .pv-hotspot-pin__core,\r\n.pe-hotspot-pin.is-shape-numbered .pe-hotspot-pin__core")
      ?? ruleBlock(".pv-hotspot-pin.is-shape-numbered .pv-hotspot-pin__core,\n.pe-hotspot-pin.is-shape-numbered .pe-hotspot-pin__core");
    assert.ok(block, "numbered hotspot pin rule not found");
    assert.match(block, /display:\s*(?:inline-)?grid/, "numbered pins must center content with grid");
    assert.match(block, /place-items:\s*center/, "numbered pins must center content on both axes");
    assert.doesNotMatch(block, /\/17px/, "numbered pins must not use a magic line-height offset");
    assert.match(block, /var\(--hotspot-text-color/, "numbered text must use the contrast-aware CSS var");
  });
});

describe("HotspotPin distance fade (T4.2)", () => {
  it("computes opacity per frame from the pure fade function, not React state", () => {
    assert.ok(/from "@react-three\/fiber"/.test(pinSource), "must import R3F hooks");
    assert.ok(/\buseFrame\b/.test(pinSource), "must update opacity every frame via useFrame");
    assert.ok(pinSource.includes("computeHotspotFadeOpacity"), "must use the pure fade math");
    assert.ok(/buttonRef\.current\.style\.opacity/.test(pinSource), "must write opacity directly to the DOM node, not via setState");
  });

  it("defaults maxDistance to 0 (unlimited/no fade) without skipping the per-frame occlusion check", () => {
    assert.ok(/maxDistance = 0/.test(pinSource), "defaults maxDistance to 0 (unlimited/no fade)");
    // The whole per-frame block must NOT early-return just because fade is
    // off - occlusion still needs to run every frame regardless of maxDistance.
    assert.ok(!/!\(maxDistance > 0\)/.test(pinSource), "must not bail out of the whole per-frame block when fade is disabled");
  });

  it("reuses a single scratch Vector3 across frames (no per-frame allocation)", () => {
    assert.ok(/useRef\(new Vector3\(\)\)/.test(pinSource));
  });
});

describe("ViewerHotspots distance fade wiring (T4.2)", () => {
  it("only enables the fade when visibilityRule.mode is 'distance'", () => {
    assert.ok(viewerSource.includes("resolveDistanceFadeMaxDistance"));
    assert.ok(/rule\.mode !== "distance"/.test(viewerSource));
    assert.ok(viewerSource.includes("maxDistance={maxDistance}"));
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

describe("HotspotMarker anchor re-resolution", () => {
  it("re-resolves the anchor once the model finishes loading instead of memoizing on scene identity alone", () => {
    // `scene` (useThree()) never changes identity when the async GLTF mesh is
    // added as a child, so a useMemo keyed only on [hotspot, scene] freezes
    // every mesh_surface anchor's status at whatever it resolved to before
    // the model existed. modelLoadPhase/modelLoadUrl must be in the deps so
    // the memo recomputes once the mesh is actually in the scene graph.
    const useMemoMatch = markerSource.match(/useMemo\(\s*\(\)\s*=>\s*resolveHotspotAnchor\(hotspot, scene\),[\s\S]*?\[([^\]]*)\]/);
    assert.ok(useMemoMatch, "HotspotMarker must memoize resolveHotspotAnchor with an explicit dependency array");
    const deps = useMemoMatch[1];
    assert.ok(deps.includes("modelLoadPhase"), "anchor memo must depend on modelLoadPhase so it recomputes when the model becomes ready");
    assert.ok(deps.includes("modelLoadUrl"), "anchor memo must depend on modelLoadUrl so it recomputes on model switch");
  });
});
