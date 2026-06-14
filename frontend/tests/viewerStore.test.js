/**
 * Unit tests for showroomV2ViewerStore transitions.
 * Tests run with Node's built-in test runner (node --test).
 * Uses a minimal localStorage stub — no browser required.
 */

import { strict as assert } from "node:assert";
import { describe, it, beforeEach } from "node:test";

// ── Stub localStorage before importing the store ─────────────────────────────
const _storage = {};
globalThis.localStorage = {
  getItem: (k) => _storage[k] ?? null,
  setItem: (k, v) => { _storage[k] = String(v); },
  removeItem: (k) => { delete _storage[k]; },
};

// Zustand create() runs synchronously in ESM; import after the stub is set.
const { useShowroomV2ViewerStore } = await import(
  "../src/stores/showroomV2ViewerStore.js"
);

function getState() {
  return useShowroomV2ViewerStore.getState();
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeShowroom(overrides = {}) {
  return {
    id: "test-showroom",
    name: "Test Showroom",
    roomConfig: { collisionDefault: true },
    products: [],
    ...overrides,
  };
}

function makeInteractivePlacement(id = "p1") {
  return { id, productId: "prod-1", isInteractive: true };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("showroomV2ViewerStore — needsRelockPrompt", () => {
  beforeEach(() => {
    // Re-initialise store to a clean state before each test
    getState().init(makeShowroom());
  });

  it("initial state has needsRelockPrompt = false", () => {
    assert.equal(getState().needsRelockPrompt, false);
  });

  it("init() always resets needsRelockPrompt to false", () => {
    // Simulate a modal close that sets the flag
    getState().init(makeShowroom());
    useShowroomV2ViewerStore.setState({ activePlacementId: "p1", needsRelockPrompt: true });
    assert.equal(getState().needsRelockPrompt, true);

    // Re-init (e.g. navigating to a different showroom)
    getState().init(makeShowroom({ id: "other-showroom" }));
    assert.equal(getState().needsRelockPrompt, false);
  });

  it("closeProductModal() sets needsRelockPrompt = true", () => {
    // Arrange: open a modal first
    useShowroomV2ViewerStore.setState({
      placements: [makeInteractivePlacement("p1")],
      activePlacementId: "p1",
    });

    // Act
    getState().closeProductModal();

    // Assert
    assert.equal(getState().activePlacementId, null);
    assert.equal(getState().needsRelockPrompt, true);
  });

  it("setRelockPrompt(false) clears the flag", () => {
    useShowroomV2ViewerStore.setState({ needsRelockPrompt: true });
    getState().setRelockPrompt(false);
    assert.equal(getState().needsRelockPrompt, false);
  });

  it("setRelockPrompt(true) sets the flag", () => {
    assert.equal(getState().needsRelockPrompt, false);
    getState().setRelockPrompt(true);
    assert.equal(getState().needsRelockPrompt, true);
  });

  it("openProductModal() does not affect needsRelockPrompt", () => {
    useShowroomV2ViewerStore.setState({
      placements: [makeInteractivePlacement("p1")],
      needsRelockPrompt: false,
    });
    // Mock document.pointerLockElement
    if (!globalThis.document) {
      globalThis.document = { pointerLockElement: null, exitPointerLock: () => {} };
    }
    getState().openProductModal("p1");
    assert.equal(getState().needsRelockPrompt, false);
  });
});

describe("showroomV2ViewerStore — collision", () => {
  beforeEach(() => {
    getState().init(makeShowroom());
  });

  it("init() sets collisionEnabled from roomConfig.collisionDefault", () => {
    getState().init(makeShowroom({ roomConfig: { collisionDefault: false } }));
    assert.equal(getState().collisionEnabled, false);
  });

  it("toggleCollision() flips collisionEnabled", () => {
    const before = getState().collisionEnabled;
    getState().toggleCollision();
    assert.equal(getState().collisionEnabled, !before);
    getState().toggleCollision();
    assert.equal(getState().collisionEnabled, before);
  });
});
