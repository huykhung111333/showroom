import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const {
  CANVAS_TOOLS,
  boundsEqual,
  classifyPointerIntent,
  createPaddedBounds,
  getOverlappingPlacementCandidates,
  resolveCanvasShortcut,
  resolvePlacementBounds,
  shouldClearSelectionFromPointer,
} = await import("../src/showroom-v2/editorInteraction.js");

describe("editor interaction helpers", () => {
  it("classifies background click separately from drag", () => {
    const down = { button: 0, clientX: 100, clientY: 100, targetType: "background" };

    assert.equal(classifyPointerIntent(down, { clientX: 103, clientY: 102 }), "background-click");
    assert.equal(classifyPointerIntent(down, { clientX: 125, clientY: 102 }), "drag");
    assert.equal(shouldClearSelectionFromPointer(down, { clientX: 103, clientY: 102 }), true);
  });

  it("does not clear selection for modifier camera gestures", () => {
    const down = { altKey: true, button: 0, clientX: 10, clientY: 10, targetType: "background" };

    assert.equal(classifyPointerIntent(down, { clientX: 28, clientY: 10 }), "camera-drag");
    assert.equal(shouldClearSelectionFromPointer(down, { clientX: 28, clientY: 10 }), false);
  });

  it("resolves transform shortcuts outside camera navigation", () => {
    assert.deepEqual(resolveCanvasShortcut({ key: "w", code: "KeyW" }, { cameraNavigationActive: false }), {
      action: "tool",
      tool: CANVAS_TOOLS.MOVE,
    });
    assert.deepEqual(resolveCanvasShortcut({ key: "c", code: "KeyC" }, { cameraNavigationActive: false }), {
      action: "tool",
      tool: CANVAS_TOOLS.CAMERA,
    });
  });

  it("keeps WASD as camera keys while camera navigation is active", () => {
    assert.deepEqual(resolveCanvasShortcut({ key: "w", code: "KeyW" }, { cameraNavigationActive: true }), {
      action: "camera-key",
      code: "KeyW",
    });
  });

  it("pads selection hit proxy bounds and provides fallback bounds", () => {
    assert.deepEqual(createPaddedBounds({ center: [1, 2, 3], size: [2, 3, 4] }, 0.1), {
      center: [1, 2, 3],
      size: [2.2, 3.2, 4.2],
    });
    assert.deepEqual(createPaddedBounds(null, 0.1), {
      center: [0, 1, 0],
      size: [1.4, 2, 1.4],
    });
  });

  it("resolvePlacementBounds prefers a placement's manual bounds override over the auto-detected bounds", () => {
    const placement = { overrides: { boundsOverride: { center: [0, 1, 0], size: [1, 1, 1] } } };
    const autoBounds = { center: [0, 5, 0], size: [10, 10, 10] };
    assert.deepEqual(resolvePlacementBounds(placement, autoBounds), placement.overrides.boundsOverride);
  });

  it("resolvePlacementBounds falls back to auto-detected bounds when there is no override", () => {
    const autoBounds = { center: [0, 5, 0], size: [10, 10, 10] };
    assert.deepEqual(resolvePlacementBounds({ overrides: null }, autoBounds), autoBounds);
    assert.deepEqual(resolvePlacementBounds({ overrides: { colorId: "red", boundsOverride: null } }, autoBounds), autoBounds);
  });

  it("resolvePlacementBounds returns null when neither an override nor auto bounds exist", () => {
    assert.equal(resolvePlacementBounds({ overrides: null }, null), null);
    assert.equal(resolvePlacementBounds(null, null), null);
  });

  it("boundsEqual treats bounds with equal center/size values as equal regardless of object identity", () => {
    const a = { center: [0, 1, 0], size: [2, 3, 4] };
    const b = { center: [0, 1, 0], size: [2, 3, 4] };
    assert.equal(boundsEqual(a, b), true);
    assert.equal(boundsEqual(a, a), true);
  });

  it("boundsEqual detects differing center or size values", () => {
    const base = { center: [0, 1, 0], size: [2, 3, 4] };
    assert.equal(boundsEqual(base, { center: [0, 1, 0.01], size: [2, 3, 4] }), false);
    assert.equal(boundsEqual(base, { center: [0, 1, 0], size: [2, 3, 4.5] }), false);
  });

  it("boundsEqual treats missing bounds as unequal unless both are the same nullish value", () => {
    const bounds = { center: [0, 1, 0], size: [2, 3, 4] };
    assert.equal(boundsEqual(null, bounds), false);
    assert.equal(boundsEqual(bounds, null), false);
    assert.equal(boundsEqual(null, null), true);
    assert.equal(boundsEqual(undefined, undefined), true);
  });

  it("extracts distinct overlapping placement candidates nearest-first", () => {
    const proxyHit = (placementId) => ({ object: { userData: { placementHitProxy: true, placementId } } });

    assert.deepEqual(
      getOverlappingPlacementCandidates([proxyHit("a"), proxyHit("b"), proxyHit("a")]),
      ["a", "b"],
    );
    assert.deepEqual(getOverlappingPlacementCandidates([proxyHit("a")]), ["a"]);
    assert.deepEqual(getOverlappingPlacementCandidates([]), []);
    assert.deepEqual(getOverlappingPlacementCandidates(undefined), []);
    // Non-proxy hits (e.g. floor/room meshes) are ignored.
    assert.deepEqual(
      getOverlappingPlacementCandidates([{ object: { userData: {} } }, proxyHit("a")]),
      ["a"],
    );
  });
});
