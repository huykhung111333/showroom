/**
 * Unit tests for useProductEditorStore.
 * Runs with Node's built-in test runner (node --test).
 */

import { strict as assert } from "node:assert";
import { describe, it, beforeEach, afterEach } from "node:test";

// Stubs required before importing the store
const _storage = {};
globalThis.localStorage = {
  getItem: (k) => _storage[k] ?? null,
  setItem: (k, v) => { _storage[k] = String(v); },
  removeItem: (k) => { delete _storage[k]; },
};

// Track fetch calls
const _fetchCalls = [];
let _fetchResponse = { ok: true, json: async () => ({}) };
globalThis.fetch = async (url, options) => {
  _fetchCalls.push({ url, options });
  return _fetchResponse;
};

const { useProductEditorStore } = await import(
  "../src/stores/useProductEditorStore.js"
);

function getState() {
  return useProductEditorStore.getState();
}

function reset() {
  _fetchCalls.length = 0;
  _fetchResponse = { ok: true, json: async () => ({}) };
  _storage["adminApiKey"] = "test-token";
  getState().init("prod-1", { name: "Widget", status: "DRAFT" }, { name: "Widget" }, null, null);
}

describe("useProductEditorStore", () => {
  beforeEach(reset);

  afterEach(() => {
    // Clear any pending timers by flipping dirty off
    const state = getState();
    if (state._autosaveTimer) clearTimeout(state._autosaveTimer);
  });

  describe("init", () => {
    it("seeds draftConfig with productMeta name when snapshot has no name", () => {
      getState().init("p2", { name: "Gadget", status: "DRAFT" }, {}, null, null);
      assert.equal(getState().draftConfig.name, "Gadget");
    });

    it("prefers snapshot name over productMeta name", () => {
      getState().init("p2", { name: "Gadget", status: "DRAFT" }, { name: "Custom" }, null, null);
      assert.equal(getState().draftConfig.name, "Custom");
    });

    it("stores publishedConfigSnapshot", () => {
      const snapshot = { name: "v1", publishedAt: "2025-01-01T00:00:00Z" };
      getState().init("p3", { name: "X", status: "PUBLISHED" }, null, snapshot, null);
      assert.deepEqual(getState().publishedConfigSnapshot, snapshot);
    });

    it("resets isDirty and autosaveStatus to initial state", () => {
      getState().updateConfig({ name: "dirty" });
      getState().init("p4", { name: "Y", status: "DRAFT" }, null, null, null);
      assert.equal(getState().isDirty, false);
      assert.equal(getState().autosaveStatus, "idle");
    });

    it("resets transient camera state", () => {
      getState().setCurrentCameraState({ position: [1, 2, 3], target: [0, 0, 0] });
      getState().init("p5", { name: "Y", status: "DRAFT" }, null, null, null);
      assert.equal(getState().currentCameraState, null);
    });
  });

  describe("updateConfig", () => {
    it("merges partial into draftConfig", () => {
      getState().updateConfig({ slug: "my-slug" });
      assert.equal(getState().draftConfig.slug, "my-slug");
    });

    it("sets isDirty = true", () => {
      assert.equal(getState().isDirty, false);
      getState().updateConfig({ slug: "x" });
      assert.equal(getState().isDirty, true);
    });

    it("schedules an autosave timer", () => {
      getState().updateConfig({ description: "hello" });
      assert.ok(getState()._autosaveTimer !== null, "autosaveTimer should be set");
    });
  });

  describe("setChecklist", () => {
    it("stores checklist in state", () => {
      const checklist = { valid: true, errors: [], warnings: [] };
      getState().setChecklist(checklist);
      assert.deepEqual(getState().checklist, checklist);
    });
  });

  describe("setEditorMode", () => {
    it("accepts known modes", () => {
      for (const mode of ["settings", "asset", "hotspot", "tour", "preview"]) {
        getState().setEditorMode(mode);
        assert.equal(getState().editorMode, mode);
      }
    });

    it("ignores unknown modes", () => {
      getState().setEditorMode("settings");
      getState().setEditorMode("invalid-mode");
      assert.equal(getState().editorMode, "settings");
    });
  });

  describe("autosave (_doAutosave)", () => {
    it("does not autosave when isDirty is false", async () => {
      assert.equal(getState().isDirty, false);
      await getState()._doAutosave();
      assert.equal(_fetchCalls.length, 0);
    });

    it("does not autosave when productId is null", async () => {
      getState().init(null, null, null, null, null);
      getState().updateConfig({ name: "X" });
      // Clear the timer to prevent background save
      clearTimeout(getState()._autosaveTimer);
      useProductEditorStore.setState({ _autosaveTimer: null, isDirty: true });
      await getState()._doAutosave();
      assert.equal(_fetchCalls.length, 0);
    });

    it("sends PATCH with config when isDirty", async () => {
      getState().updateConfig({ slug: "autosaved" });
      clearTimeout(getState()._autosaveTimer);
      useProductEditorStore.setState({ _autosaveTimer: null });
      await getState()._doAutosave();
      assert.equal(_fetchCalls.length, 1);
      const call = _fetchCalls[0];
      assert.ok(call.url.includes("/products/prod-1/draft"));
      assert.equal(call.options.method, "PATCH");
      const body = JSON.parse(call.options.body);
      assert.equal(body.config.slug, "autosaved");
    });

    it("sets autosaveStatus = saved after successful save", async () => {
      getState().updateConfig({ slug: "x" });
      clearTimeout(getState()._autosaveTimer);
      useProductEditorStore.setState({ _autosaveTimer: null });
      await getState()._doAutosave();
      assert.equal(getState().autosaveStatus, "saved");
      assert.equal(getState().isDirty, false);
    });

    it("sets autosaveStatus = error on network failure", async () => {
      _fetchResponse = { ok: false, json: async () => ({ message: "fail" }) };
      getState().updateConfig({ slug: "x" });
      clearTimeout(getState()._autosaveTimer);
      useProductEditorStore.setState({ _autosaveTimer: null });
      await getState()._doAutosave();
      assert.equal(getState().autosaveStatus, "error");
    });
  });

  describe("hotspot actions", () => {
    it("addHotspot creates a hotspot with a localId", () => {
      const localId = getState().addHotspot({ x: 1, y: 0, z: 2 });
      assert.ok(typeof localId === "string" && localId.startsWith("hs-"));
      const hotspots = getState().draftConfig.hotspots;
      assert.equal(hotspots.length, 1);
      assert.equal(hotspots[0].localId, localId);
    });

    it("removeHotspot removes by localId", () => {
      const id = getState().addHotspot({ x: 0, y: 0, z: 0 });
      getState().removeHotspot(id);
      assert.equal(getState().draftConfig.hotspots.length, 0);
    });

    it("undoHotspot restores previous hotspot list", () => {
      const id = getState().addHotspot({ x: 0, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      getState().removeHotspot(id);
      clearTimeout(getState()._autosaveTimer);
      getState().undoHotspot();
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.hotspots.length, 1);
    });

    it("updateHotspot patches existing hotspot", () => {
      const id = getState().addHotspot({ x: 0, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      getState().updateHotspot(id, { title: "Detail A" });
      clearTimeout(getState()._autosaveTimer);
      const hs = getState().draftConfig.hotspots.find((h) => h.localId === id);
      assert.equal(hs.title, "Detail A");
    });
  });

  describe("tour actions", () => {
    it("addTourStep appends a step with a localId", () => {
      const localId = getState().addTourStep({ position: [0, 1, 3], target: [0, 0, 0] });
      clearTimeout(getState()._autosaveTimer);
      assert.ok(typeof localId === "string" && localId.startsWith("ts-"));
      const steps = getState().draftConfig.tour.steps;
      assert.equal(steps.length, 1);
    });

    it("setCurrentCameraState stores the live editor camera without marking the draft dirty", () => {
      const timerBefore = getState()._autosaveTimer;
      getState().setCurrentCameraState({ position: [2, 3, 4], target: [0.5, 0, -1] });
      assert.deepEqual(getState().currentCameraState, { position: [2, 3, 4], target: [0.5, 0, -1] });
      assert.equal(getState().isDirty, false);
      assert.equal(getState()._autosaveTimer, timerBefore);
    });

    it("addTourStep can capture the current editor camera state", () => {
      getState().setCurrentCameraState({ position: [2, 3, 4], target: [0.5, 0, -1] });
      const localId = getState().addTourStep(getState().currentCameraState);
      clearTimeout(getState()._autosaveTimer);
      const step = getState().draftConfig.tour.steps.find((s) => s.localId === localId);
      assert.deepEqual(step.cameraPosition, [2, 3, 4]);
      assert.deepEqual(step.cameraTarget, [0.5, 0, -1]);
    });

    it("reorderTourSteps moves steps correctly", () => {
      const a = getState().addTourStep({ position: [0, 1, 3], target: [0, 0, 0] });
      clearTimeout(getState()._autosaveTimer);
      const b = getState().addTourStep({ position: [1, 1, 3], target: [0, 0, 0] });
      clearTimeout(getState()._autosaveTimer);
      getState().reorderTourSteps(0, 1);
      clearTimeout(getState()._autosaveTimer);
      const steps = getState().draftConfig.tour.steps;
      assert.equal(steps[0].localId, b);
      assert.equal(steps[1].localId, a);
    });
  });

  describe("productInfo (T4)", () => {
    it("updateConfig stores tagline inside productInfo", () => {
      getState().updateConfig({ productInfo: { tagline: "Best chair ever" } });
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.productInfo.tagline, "Best chair ever");
    });

    it("updateConfig preserves other productInfo keys when updating tagline", () => {
      getState().updateConfig({ productInfo: { tagline: "First", cta: { label: "Buy Now", url: "https://example.com" } } });
      clearTimeout(getState()._autosaveTimer);
      getState().updateConfig({ productInfo: { ...getState().draftConfig.productInfo, tagline: "Updated" } });
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.productInfo.tagline, "Updated");
      assert.equal(getState().draftConfig.productInfo.cta.label, "Buy Now");
    });

    it("updateConfig stores specs array in productInfo", () => {
      const specs = [{ label: "Weight", value: "5kg" }, { label: "Color", value: "Black" }];
      getState().updateConfig({ productInfo: { specs } });
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.productInfo.specs.length, 2);
      assert.equal(getState().draftConfig.productInfo.specs[0].label, "Weight");
    });
  });

  describe("keyboard shortcut actions (T5)", () => {
    it("_triggerImmediateSave cancels pending timer and runs save", async () => {
      getState().updateConfig({ name: "immediate-save-test" });
      const timerBefore = getState()._autosaveTimer;
      assert.ok(timerBefore !== null, "autosaveTimer should be set after updateConfig");
      const savePromise = getState()._triggerImmediateSave();
      assert.equal(getState()._autosaveTimer, null, "timer must be cleared immediately");
      await savePromise;
      assert.equal(_fetchCalls.length, 1, "one fetch call should have been made");
    });

    it("setEditorMode cycles through all modes correctly", () => {
      for (const mode of ["settings", "asset", "hotspot", "tour", "preview"]) {
        getState().setEditorMode(mode);
        assert.equal(getState().editorMode, mode);
      }
    });
  });

  describe("publish checklist gate", () => {
    it("checklist valid:false blocks publish (store state check)", () => {
      getState().setChecklist({ valid: false, errors: [{ code: "MISSING_MODEL", message: "No model" }], warnings: [] });
      assert.equal(getState().checklist.valid, false);
      assert.equal(getState().checklist.errors[0].code, "MISSING_MODEL");
    });

    it("checklist valid:true indicates ready to publish", () => {
      getState().setChecklist({ valid: true, errors: [], warnings: [] });
      assert.equal(getState().checklist.valid, true);
    });
  });
});
