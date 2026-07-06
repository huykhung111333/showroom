import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const {
  CANVAS_TOOLS,
  classifyPointerIntent,
  createPaddedBounds,
  getOverlappingPlacementCandidates,
  resolveCanvasShortcut,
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
