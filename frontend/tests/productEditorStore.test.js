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
const { setCsrfToken } = await import("../src/admin/csrfToken.js");

function getState() {
  return useProductEditorStore.getState();
}

function reset() {
  _fetchCalls.length = 0;
  _fetchResponse = { ok: true, json: async () => ({}) };
  setCsrfToken(null);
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

    it("preserves the inspector tab when the same product is re-initialized", () => {
      getState().init("product-a", { name: "A" }, {}, null, null, null);
      getState().setInspectorTab("publish");
      getState().init("product-a", { name: "A" }, {}, null, null, null);
      assert.equal(getState().inspectorTab, "publish");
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

    it("stores hotspotClickCounts (T4.3)", () => {
      getState().init("p6", { name: "Y", status: "DRAFT" }, null, null, null, null, null, null, { "hs-1": 5 });
      assert.deepEqual(getState().hotspotClickCounts, { "hs-1": 5 });
    });

    it("defaults hotspotClickCounts to an empty object when omitted or malformed", () => {
      getState().init("p7", { name: "Y", status: "DRAFT" }, null, null, null);
      assert.deepEqual(getState().hotspotClickCounts, {});

      getState().init("p8", { name: "Y", status: "DRAFT" }, null, null, null, null, null, null, null);
      assert.deepEqual(getState().hotspotClickCounts, {});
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

    it("coalesces a rapid burst of calls (e.g. a slider drag) into a single undo entry", () => {
      const before = getState()._draftUndoStack.length;
      for (let i = 0; i < 20; i++) {
        getState().updateConfig({ cameraConfig: { fov: 40 + i } });
      }
      assert.equal(getState()._draftUndoStack.length, before + 1, "20 rapid calls push exactly one undo entry");
      assert.equal(getState().draftConfig.cameraConfig.fov, 59, "the final value from the burst is still applied");
    });

    it("starts a new undo entry once the coalescing window has elapsed", () => {
      const before = getState()._draftUndoStack.length;
      getState().updateConfig({ cameraConfig: { fov: 40 } });
      assert.equal(getState()._draftUndoStack.length, before + 1);
      // Simulate time passing beyond the coalescing window.
      useProductEditorStore.setState({ _lastConfigEditAt: Date.now() - 1000 });
      getState().updateConfig({ cameraConfig: { fov: 41 } });
      assert.equal(getState()._draftUndoStack.length, before + 2, "a call after the window opens a new undo entry");
    });

    it("{ undo: false } records the change without touching undo history", () => {
      const beforeStack = getState()._draftUndoStack.length;
      const beforeRedo = getState()._draftRedoStack;
      getState().updateConfig({ description: "synthetic fix-up" }, { undo: false });
      assert.equal(getState().draftConfig.description, "synthetic fix-up", "change is still applied");
      assert.equal(getState().isDirty, true, "still marked dirty so it gets autosaved");
      assert.equal(getState()._draftUndoStack.length, beforeStack, "no new undo entry is pushed");
      assert.equal(getState()._draftRedoStack, beforeRedo, "redo stack is left untouched");
    });
  });

  describe("setChecklist", () => {
    it("stores checklist in state", () => {
      const checklist = { valid: true, errors: [], warnings: [] };
      getState().setChecklist(checklist);
      assert.deepEqual(getState().checklist, checklist);
    });
  });

  describe("model asset loading", () => {
    it("selectModelAsset marks the selected asset as loading", () => {
      getState().selectModelAsset({
        id: "asset-1",
        key: "models/chair.glb",
        publicUrl: "https://assets.example/chair.glb",
      });
      clearTimeout(getState()._autosaveTimer);

      assert.equal(getState().draftConfig.modelAssetId, "asset-1");
      assert.equal(getState().draftConfig.modelUrl, "https://assets.example/chair.glb");
      assert.equal(getState().activeModelStatus.assetId, "asset-1");
      assert.equal(getState().activeModelStatus.status, "loading");
      assert.equal(getState().isDirty, true);
    });

    it("selectModelAsset resets model-specific variants when the asset changes", () => {
      getState().init("p-variants", { name: "Widget", status: "DRAFT" }, {
        name: "Widget",
        modelAssetId: "asset-old",
        modelUrl: "https://assets.example/old.glb",
        colors: [
          { id: "color-old", label: "Old Color", value: "#ff0000", preserveOriginal: false, targetMaterialNames: ["OldBody"] },
        ],
        materials: [
          { id: "mat-old", label: "Old Material", roughness: 0.6, metalness: 0, preserveOriginal: false, targetMaterialNames: ["OldBody"] },
        ],
        defaultColorId: "color-old",
        defaultMaterialId: "mat-old",
      }, null, null);
      getState().setPreviewColor("color-old");
      getState().setPreviewMaterial("mat-old");

      getState().selectModelAsset({
        id: "asset-new",
        key: "models/new.glb",
        publicUrl: "https://assets.example/new.glb",
      });
      clearTimeout(getState()._autosaveTimer);

      assert.deepEqual(getState().draftConfig.colors.map((color) => color.id), ["original"]);
      assert.deepEqual(getState().draftConfig.materials, []);
      assert.equal(getState().draftConfig.defaultColorId, "original");
      assert.equal(getState().draftConfig.defaultMaterialId, null);
      assert.equal(getState().previewColorId, "original");
      assert.equal(getState().previewMaterialId, null);
      assert.deepEqual(getState().modelMaterialOptions, []);
    });

    it("selectModelAsset preserves variants when selecting the same asset again", () => {
      getState().init("p-same-asset", { name: "Widget", status: "DRAFT" }, {
        name: "Widget",
        modelAssetId: "asset-1",
        modelUrl: "https://assets.example/chair.glb",
        colors: [
          { id: "color-keep", label: "Keep Color", value: "#00ff00", preserveOriginal: false, targetMaterialNames: ["Body"] },
        ],
        materials: [
          { id: "mat-keep", label: "Keep Material", roughness: 0.4, metalness: 0, preserveOriginal: false, targetMaterialNames: ["Body"] },
        ],
        defaultColorId: "color-keep",
        defaultMaterialId: "mat-keep",
      }, null, null);

      getState().selectModelAsset({
        id: "asset-1",
        key: "models/chair-renamed.glb",
        publicUrl: "https://assets.example/chair.glb",
      });
      clearTimeout(getState()._autosaveTimer);

      assert.ok(getState().draftConfig.colors.some((color) => color.id === "color-keep"));
      assert.ok(getState().draftConfig.materials.some((material) => material.id === "mat-keep"));
      assert.equal(getState().draftConfig.defaultColorId, "color-keep");
      assert.equal(getState().draftConfig.defaultMaterialId, "mat-keep");
    });

    it("reportActiveModelStatus mirrors the lifecycle controller's ready verdict and stores material targets", () => {
      getState().selectModelAsset({
        id: "asset-1",
        key: "models/chair.glb",
        publicUrl: "https://assets.example/chair.glb",
      });
      clearTimeout(getState()._autosaveTimer);
      getState().setModelMaterialOptions([{ name: "Fabric", meshCount: 2 }]);
      getState().reportActiveModelStatus({ modelUrl: "https://assets.example/chair.glb", status: "ready" });

      assert.equal(getState().activeModelStatus.status, "ready");
      assert.deepEqual(getState().modelMaterialOptions, [{ name: "Fabric", meshCount: 2 }]);
    });

    it("reportActiveModelStatus ignores a stale model URL after a faster second selection", () => {
      getState().selectModelAsset({
        id: "asset-a",
        key: "models/a.glb",
        publicUrl: "https://assets.example/a.glb",
      });
      clearTimeout(getState()._autosaveTimer);
      getState().selectModelAsset({
        id: "asset-b",
        key: "models/b.glb",
        publicUrl: "https://assets.example/b.glb",
      });
      clearTimeout(getState()._autosaveTimer);

      // The real caller (ProductEditorCanvas) already bails out before this
      // point when event.url !== the current draft modelUrl; this proves the
      // store itself is also safe if ever called directly with a stale URL.
      getState().reportActiveModelStatus({ modelUrl: "https://assets.example/a.glb", status: "ready" });

      assert.equal(getState().draftConfig.modelAssetId, "asset-b");
      assert.equal(getState().activeModelStatus.assetId, "asset-b");
      assert.equal(getState().activeModelStatus.status, "loading");
    });
  });

  describe("setEditorMode", () => {
    it("accepts known modes", () => {
      for (const mode of ["settings", "view", "asset", "gallery", "variants", "intro", "hotspot", "preview"]) {
        getState().setEditorMode(mode);
        assert.equal(getState().editorMode, mode);
      }
    });

    it("ignores unknown modes", () => {
      getState().setEditorMode("settings");
      getState().setEditorMode("invalid-mode");
      assert.equal(getState().editorMode, "settings");
    });

    it("returns from preview to the authoring workspace that opened it", () => {
      getState().setEditorMode("hotspot");
      getState().setEditorMode("preview");

      assert.equal(getState().editorMode, "preview");
      assert.equal(getState().previewReturnMode, "hotspot");

      getState().exitPreview();

      assert.equal(getState().editorMode, "hotspot");
      assert.equal(getState().previewReturnMode, null);
    });

    it("does not replace the preview return workspace when preview is requested twice", () => {
      getState().setEditorMode("gallery");
      getState().setEditorMode("preview");
      getState().setEditorMode("preview");
      getState().exitPreview();

      assert.equal(getState().editorMode, "gallery");
    });

    it("cancels a hotspot placement or move when leaving the Hotspots workspace", () => {
      getState().setEditorMode("hotspot");
      getState().setHotspotPlacementMode("surface");
      getState().setEditorMode("gallery");

      assert.equal(getState().editorMode, "gallery");
      assert.equal(getState().hotspotPlacementMode, "idle");
      assert.equal(getState().movingHotspotLocalId, null);

      getState().setEditorMode("hotspot");
      getState().startMovingHotspot("hotspot-1");
      getState().setEditorMode("preview");

      assert.equal(getState().hotspotPlacementMode, "idle");
      assert.equal(getState().movingHotspotLocalId, null);
    });

    it("clears the selected hotspot when leaving the Hotspots workspace", () => {
      getState().setEditorMode("hotspot");
      getState().selectHotspot("hotspot-1");

      getState().setEditorMode("gallery");

      assert.equal(getState().editorMode, "gallery");
      assert.equal(getState().selectedHotspotLocalId, null);
    });
  });

  describe("gallery actions", () => {
    it("adds a READY image asset to the gallery", () => {
      getState().addGalleryImage({
        id: "image-1",
        key: "images/hero.png",
        publicUrl: "https://assets.example/images/hero.png",
        metadata: { name: "Hero" },
      });
      clearTimeout(getState()._autosaveTimer);

      const [item] = getState().draftConfig.gallery;
      assert.equal(item.assetId, "image-1");
      assert.equal(item.key, "images/hero.png");
      assert.equal(item.url, "https://assets.example/images/hero.png");
      assert.equal(item.title, "Hero");
      assert.equal(item.sortOrder, 0);
      assert.equal(getState().isDirty, true);
    });

    it("does not duplicate the same gallery asset", () => {
      const asset = {
        id: "image-1",
        key: "images/hero.png",
        publicUrl: "https://assets.example/images/hero.png",
      };
      getState().addGalleryImage(asset);
      getState().addGalleryImage(asset);
      clearTimeout(getState()._autosaveTimer);

      assert.equal(getState().draftConfig.gallery.length, 1);
    });

    it("updates, reorders, removes, and sets default gallery images", () => {
      getState().addGalleryImage({ id: "image-1", key: "images/a.png", publicUrl: "https://assets.example/a.png" });
      getState().addGalleryImage({ id: "image-2", key: "images/b.png", publicUrl: "https://assets.example/b.png" });
      clearTimeout(getState()._autosaveTimer);

      const firstId = getState().draftConfig.gallery[0].id;
      const secondId = getState().draftConfig.gallery[1].id;
      getState().updateGalleryImage(firstId, { title: "Updated", description: "Detail", altText: "Alt" });
      getState().reorderGalleryImage(0, 1);
      getState().setDefaultGalleryImage(firstId);
      getState().removeGalleryImage(secondId);
      clearTimeout(getState()._autosaveTimer);

      assert.equal(getState().draftConfig.gallery.length, 1);
      assert.equal(getState().draftConfig.gallery[0].id, firstId);
      assert.equal(getState().draftConfig.gallery[0].title, "Updated");
      assert.equal(getState().draftConfig.gallery[0].description, "Detail");
      assert.equal(getState().draftConfig.gallery[0].altText, "Alt");
      assert.equal(getState().draftConfig.gallery[0].sortOrder, 0);
      assert.equal(getState().draftConfig.thumbnailAssetId, "image-1");
    });

    it("sets and clears thumbnail without mutating gallery", () => {
      getState().addGalleryImage({ id: "image-1", key: "images/a.png", publicUrl: "https://assets.example/a.png" });
      clearTimeout(getState()._autosaveTimer);

      const beforeGallery = getState().draftConfig.gallery;
      getState().setThumbnailAsset("standalone-image");
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.thumbnailAssetId, "standalone-image");
      assert.deepEqual(getState().draftConfig.gallery, beforeGallery);

      getState().clearThumbnailAsset();
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.thumbnailAssetId, null);
      assert.deepEqual(getState().draftConfig.gallery, beforeGallery);
    });

    it("clears thumbnail when removing the gallery image used as thumbnail", () => {
      getState().addGalleryImage({ id: "image-1", key: "images/a.png", publicUrl: "https://assets.example/a.png" });
      getState().addGalleryImage({ id: "image-2", key: "images/b.png", publicUrl: "https://assets.example/b.png" });
      clearTimeout(getState()._autosaveTimer);

      const targetId = getState().draftConfig.gallery[0].id;
      getState().setDefaultGalleryImage(targetId);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.thumbnailAssetId, "image-1");

      getState().removeGalleryImage(targetId);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.thumbnailAssetId, null);
      assert.equal(getState().draftConfig.gallery.length, 1);
    });
  });

  describe("autosave (_doAutosave)", () => {
    it("prepareForDraftReset cancels a queued autosave", async () => {
      getState().updateConfig({ name: "discard me" });
      assert.ok(getState()._autosaveTimer);
      await getState().prepareForDraftReset();
      assert.equal(getState()._autosaveTimer, null);
      assert.equal(_fetchCalls.length, 0);
    });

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
      // _doAutosave makes 2 calls: PATCH /draft + POST /validate (checklist refresh)
      assert.equal(_fetchCalls.length, 2);
      const call = _fetchCalls.find((c) => c.options?.method === "PATCH");
      assert.ok(call, "PATCH draft call should exist");
      assert.ok(call.url.includes("/products/prod-1/draft"));
      const body = JSON.parse(call.options.body);
      assert.equal(body.config.slug, "autosaved");
    });

    it("autosave uses cookie session transport instead of legacy Bearer storage", async () => {
      setCsrfToken("csrf-test");
      getState().init("prod-session", { name: "Widget", status: "DRAFT" }, { name: "Widget" }, null, null, null, null, "__session__");
      getState().updateConfig({ slug: "session-save" });
      clearTimeout(getState()._autosaveTimer);
      useProductEditorStore.setState({ _autosaveTimer: null });

      await getState()._doAutosave();

      const call = _fetchCalls.find((c) => c.options?.method === "PATCH");
      assert.ok(call, "PATCH draft call should exist");
      assert.equal(call.options.credentials, "include");
      assert.equal(call.options.headers.Authorization, undefined);
      assert.equal(call.options.headers["X-CSRF-Token"], "csrf-test");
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
      const result = await getState()._doAutosave();
      assert.deepEqual(result, { ok: false });
      assert.equal(getState().autosaveStatus, "error");
      assert.equal(getState().isDirty, true);
    });
  });

  // --- T7: autosave lost-update guard ---------------------------------------
  // A save response must never mark edits made *after* it dispatched as saved.
  describe("autosave lost-update guard (T7)", () => {
    // Installs a fetch whose FIRST PATCH is held open until release() is called;
    // every other request (later PATCHes, POST /validate) resolves immediately.
    function installDeferredPatch() {
      const patchBodies = [];
      let release;
      const original = globalThis.fetch;
      let patchCount = 0;
      globalThis.fetch = (url, options) => {
        if (options?.method === "PATCH") {
          patchBodies.push(JSON.parse(options.body));
          if (++patchCount === 1) {
            return new Promise((resolve) => {
              release = () => resolve({ ok: true, json: async () => ({}) });
            });
          }
        }
        return Promise.resolve({ ok: true, json: async () => ({}) });
      };
      return { patchBodies, release: () => release(), restore: () => { globalThis.fetch = original; } };
    }

    function primeSave() {
      // Clear the debounce so we drive _doAutosave() explicitly.
      clearTimeout(getState()._autosaveTimer);
      useProductEditorStore.setState({ _autosaveTimer: null });
    }

    it("re-persists an edit made while a save was in flight (no lost update)", async () => {
      const fetchCtl = installDeferredPatch();
      try {
        getState().updateConfig({ slug: "first" });
        primeSave();
        const savePromise = getState()._doAutosave();

        // Operator keeps editing while the first PATCH is still pending.
        getState().updateConfig({ slug: "second" });
        primeSave();

        fetchCtl.release();
        const result = await savePromise;

        assert.equal(result.ok, true);
        // The newer edit was persisted by a follow-up PATCH, not silently dropped.
        assert.equal(fetchCtl.patchBodies.length, 2, "a second PATCH persists the mid-flight edit");
        assert.equal(fetchCtl.patchBodies[0].config.slug, "first");
        assert.equal(fetchCtl.patchBodies[1].config.slug, "second");
        assert.equal(getState().draftConfig.slug, "second");
        assert.equal(getState().isDirty, false, "clean only after the LATEST edit was saved");
      } finally {
        fetchCtl.restore();
        clearTimeout(getState()._autosaveTimer);
      }
    });

    it("does not mark the draft clean when the stale response resolves but newer edits exist", async () => {
      const fetchCtl = installDeferredPatch();
      try {
        getState().updateConfig({ slug: "first" });
        primeSave();
        const savePromise = getState()._doAutosave();
        const revAtDispatch = getState().editRevision;

        getState().updateConfig({ slug: "second" });
        primeSave();
        assert.notEqual(getState().editRevision, revAtDispatch, "edit advanced the revision");

        fetchCtl.release();
        await savePromise;

        // Even though the FIRST (stale) response came back OK, the second edit
        // drove a fresh PATCH; the guard never let the stale response win.
        assert.equal(getState().draftConfig.slug, "second");
      } finally {
        fetchCtl.restore();
        clearTimeout(getState()._autosaveTimer);
      }
    });

    it("coalesces concurrent save calls into a single in-flight chain", async () => {
      const fetchCtl = installDeferredPatch();
      try {
        getState().updateConfig({ slug: "only" });
        primeSave();

        const p1 = getState()._doAutosave();
        const p2 = getState()._doAutosave(); // must await the same chain, not start a 2nd PATCH

        fetchCtl.release();
        const [r1, r2] = await Promise.all([p1, p2]);

        assert.equal(r1.ok, true);
        assert.equal(r2.ok, true);
        assert.equal(fetchCtl.patchBodies.length, 1, "only one PATCH runs for two concurrent callers");
        assert.equal(getState().isDirty, false);
      } finally {
        fetchCtl.restore();
        clearTimeout(getState()._autosaveTimer);
      }
    });

    it("discards a save response after the editor switched products (no cross-product clobber)", async () => {
      // A save for product A is in flight; the editor loads product B before it
      // resolves. A's response must NOT touch B's state (was: B marked saved,
      // draftRevision overwritten by A's response).
      let release;
      const original = globalThis.fetch;
      globalThis.fetch = (url, options) => {
        if (options?.method === "PATCH") {
          return new Promise((resolve) => {
            release = () => resolve({ ok: true, status: 200, json: async () => ({ revision: 2 }) });
          });
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      };
      try {
        getState().init("prodA", { name: "A", status: "DRAFT" }, { name: "A" }, null, null, null, null, "__session__", {}, 1);
        getState().updateConfig({ slug: "a-edit" });
        primeSave();
        const savePromise = getState()._doAutosave(); // PATCH for prodA is pending

        // Switch to a brand-new product B (fresh: not dirty, revision 5).
        getState().init("prodB", { name: "B", status: "DRAFT" }, { name: "B" }, null, null, null, null, "__session__", {}, 5);
        assert.equal(getState().productId, "prodB");
        assert.equal(getState().draftRevision, 5);
        assert.equal(getState().isDirty, false);

        release();
        const result = await savePromise;

        assert.equal(result.superseded, true, "A's save reports superseded, applies nothing");
        assert.equal(getState().productId, "prodB");
        assert.equal(getState().draftRevision, 5, "B's revision is NOT overwritten by A's response");
        assert.equal(getState().isDirty, false);
      } finally {
        globalThis.fetch = original;
        clearTimeout(getState()._autosaveTimer);
      }
    });

    it("an old product's save completing does not orphan the new product's single-flight guard", async () => {
      // Repro of the A -> B -> edit-B chain: a save for A is in flight; the
      // editor loads B and starts a save for B; A resolves and its finally must
      // NOT clear B's guard, or the next B edit starts a SECOND concurrent B
      // PATCH (duplicate baseRevision -> false 409).
      const patchUrls = [];
      const releasers = {};
      const original = globalThis.fetch;
      globalThis.fetch = (url, options) => {
        if (options?.method === "PATCH") {
          patchUrls.push(url);
          const pid = url.match(/products\/([^/]+)\/draft/)?.[1];
          if (pid && !(pid in releasers)) {
            return new Promise((resolve) => {
              releasers[pid] = () => resolve({ ok: true, status: 200, json: async () => ({ revision: 2 }) });
            });
          }
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      };
      const patchCountFor = (pid) => patchUrls.filter((u) => u.includes(`/products/${pid}/draft`)).length;
      try {
        getState().init("prodA", { name: "A", status: "DRAFT" }, { name: "A" }, null, null, null, null, "__session__", {}, 1);
        getState().updateConfig({ slug: "a" });
        primeSave();
        const pA = getState()._doAutosave(); // PATCH prodA pending

        getState().init("prodB", { name: "B", status: "DRAFT" }, { name: "B" }, null, null, null, null, "__session__", {}, 5);
        getState().updateConfig({ slug: "b1" });
        primeSave();
        const pB = getState()._doAutosave(); // PATCH prodB pending (owns _savePromise)
        assert.equal(patchCountFor("prodB"), 1);

        releasers["prodA"](); // A resolves (superseded); its finally must not clear B's guard
        await pA;

        // Edit B again and trigger a save — must reuse B's in-flight chain, not
        // start a second concurrent PATCH.
        getState().updateConfig({ slug: "b2" });
        primeSave();
        getState()._doAutosave();
        assert.equal(patchCountFor("prodB"), 1, "no second concurrent PATCH for B while its save is in flight");

        releasers["prodB"]();
        await pB;
      } finally {
        globalThis.fetch = original;
        clearTimeout(getState()._autosaveTimer);
      }
    });

    it("a stale save does not apply after navigating away and back to the same product (A -> B -> A)", async () => {
      // productId equality is not enough: A -> B -> A returns to the same
      // productId but a NEW editor session. The stale session-1 save must not
      // touch the freshly reloaded A (was: revision overwritten, status flipped).
      let releaseA;
      const original = globalThis.fetch;
      globalThis.fetch = (url, options) => {
        if (options?.method === "PATCH" && url.includes("/products/prodA/draft") && !releaseA) {
          return new Promise((resolve) => {
            releaseA = () => resolve({ ok: true, status: 200, json: async () => ({ revision: 2 }) });
          });
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      };
      try {
        // Session 1: product A at revision 1, edit, start a save (pending).
        getState().init("prodA", { name: "A", status: "DRAFT" }, { name: "A" }, null, null, null, null, "__session__", {}, 1);
        getState().updateConfig({ slug: "a-edit" });
        primeSave();
        const pA = getState()._doAutosave();

        // Navigate away to B, then BACK to A as a fresh session (revision 9).
        getState().init("prodB", { name: "B", status: "DRAFT" }, { name: "B" }, null, null, null, null, "__session__", {}, 5);
        getState().init("prodA", { name: "A", status: "DRAFT" }, { name: "A" }, null, null, null, null, "__session__", {}, 9);
        assert.equal(getState().productId, "prodA");
        assert.equal(getState().draftRevision, 9);
        assert.equal(getState().isDirty, false);
        assert.equal(getState().autosaveStatus, "idle");

        releaseA(); // session-1 save resolves; must be discarded
        const result = await pA;

        assert.equal(result.superseded, true, "stale session-1 save applies nothing");
        assert.equal(getState().draftRevision, 9, "reloaded A's revision is NOT overwritten by the stale response");
        assert.equal(getState().isDirty, false);
        assert.equal(getState().autosaveStatus, "idle", "stale response did not flip status to saving/saved");
      } finally {
        globalThis.fetch = original;
        clearTimeout(getState()._autosaveTimer);
      }
    });

    it("does not apply a stale checklist validation after the editor switches products", async () => {
      // A validation request may still be pending after its save completed.
      // Loading B starts a new editor session, so A's checklist response must
      // not replace the checklist fetched for B.
      let releaseValidation;
      const original = globalThis.fetch;
      globalThis.fetch = (url, options) => {
        if (options?.method === "POST" && url.includes("/products/prodA/validate")) {
          return new Promise((resolve) => {
            releaseValidation = () => resolve({
              ok: true,
              status: 200,
              json: async () => ({ valid: true, errors: [{ code: "FROM_A" }], warnings: [] }),
            });
          });
        }
        return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
      };
      try {
        getState().init("prodA", { name: "A", status: "DRAFT" }, { name: "A" }, null, {
          valid: false, errors: [{ code: "A_INITIAL" }], warnings: [],
        });
        const validation = getState()._validateChecklist();

        getState().init("prodB", { name: "B", status: "DRAFT" }, { name: "B" }, null, {
          valid: false, errors: [{ code: "B_INITIAL" }], warnings: [],
        });
        releaseValidation();
        await validation;

        assert.equal(getState().productId, "prodB");
        assert.deepEqual(getState().checklist, {
          valid: false, errors: [{ code: "B_INITIAL" }], warnings: [],
        }, "A's late validation does not overwrite B's checklist");
        assert.equal(getState().checklistValidating, false);
      } finally {
        globalThis.fetch = original;
        clearTimeout(getState()._autosaveTimer);
      }
    });
  });

  // --- T8: optimistic draft revision ----------------------------------------
  describe("optimistic revision (T8)", () => {
    function primeSave() {
      clearTimeout(getState()._autosaveTimer);
      useProductEditorStore.setState({ _autosaveTimer: null });
    }

    it("seeds draftRevision from init and sends it as baseRevision, advancing on save", async () => {
      getState().init("prod-rev", { name: "R", status: "DRAFT" }, { name: "R" }, null, null, null, null, "__session__", {}, 5);
      assert.equal(getState().draftRevision, 5);

      getState().updateConfig({ slug: "x" });
      primeSave();
      _fetchResponse = { ok: true, status: 200, json: async () => ({ revision: 6 }) };
      await getState()._doAutosave();

      const patch = _fetchCalls.find((c) => c.options?.method === "PATCH");
      assert.equal(JSON.parse(patch.options.body).baseRevision, 5, "sends the known revision");
      assert.equal(getState().draftRevision, 6, "advances to the server revision");
      assert.equal(getState().autosaveStatus, "saved");
      assert.equal(getState().isDirty, false);
    });

    it("does not send baseRevision when the revision is unknown (legacy load)", async () => {
      getState().init("prod-rev-legacy", { name: "R", status: "DRAFT" }, { name: "R" }, null, null);
      assert.equal(getState().draftRevision, null);
      getState().updateConfig({ slug: "x" });
      primeSave();
      await getState()._doAutosave();
      const patch = _fetchCalls.find((c) => c.options?.method === "PATCH");
      assert.equal("baseRevision" in JSON.parse(patch.options.body), false);
    });

    it("marks a conflict on 409 and keeps the draft dirty (no silent overwrite)", async () => {
      getState().init("prod-rev2", { name: "R", status: "DRAFT" }, { name: "R" }, null, null, null, null, "__session__", {}, 2);
      getState().updateConfig({ slug: "y" });
      primeSave();
      _fetchResponse = {
        ok: false,
        status: 409,
        json: async () => ({ message: "conflict", details: { code: "DRAFT_REVISION_CONFLICT", currentRevision: 3 } }),
      };
      const result = await getState()._doAutosave();
      assert.equal(result.ok, false);
      assert.equal(result.conflict, true);
      assert.equal(getState().autosaveStatus, "conflict");
      assert.equal(getState().isDirty, true, "keeps unsaved edits");
    });

    it("reloadLatestDraft re-initializes from the server and clears the conflict", async () => {
      getState().init("prod-conflict-reload", { name: "R", status: "DRAFT" }, { name: "R" }, null, null, null, null, "__session__", {}, 2);
      getState().updateConfig({ slug: "y" });
      primeSave();
      _fetchResponse = {
        ok: false,
        status: 409,
        json: async () => ({ message: "conflict", details: { code: "DRAFT_REVISION_CONFLICT", currentRevision: 3 } }),
      };
      await getState()._doAutosave();
      assert.equal(getState().autosaveStatus, "conflict");

      _fetchResponse = {
        ok: true,
        status: 200,
        json: async () => ({
          product: { id: "prod-conflict-reload", name: "R (server)", status: "DRAFT" },
          draft: { configSnapshot: { name: "R (server)" }, revision: 3, previewToken: null },
          publishedConfig: null,
          checklist: null,
          hotspotClickCounts: {},
        }),
      };
      const result = await getState().reloadLatestDraft();
      assert.equal(result.ok, true);
      assert.equal(getState().autosaveStatus, "idle");
      assert.equal(getState().isDirty, false, "reload discards the unsaved local edit");
      assert.equal(getState().draftRevision, 3);
      assert.equal(getState().draftConfig.name, "R (server)");
    });

    it("keepChangesAfterConflict re-arms with the fresh revision and keeps local edits", async () => {
      getState().init("prod-conflict-keep", { name: "R", status: "DRAFT" }, { name: "R" }, null, null, null, null, "__session__", {}, 2);
      getState().updateConfig({ slug: "y" });
      primeSave();
      _fetchResponse = {
        ok: false,
        status: 409,
        json: async () => ({ message: "conflict", details: { code: "DRAFT_REVISION_CONFLICT", currentRevision: 3 } }),
      };
      await getState()._doAutosave();
      assert.equal(getState().autosaveStatus, "conflict");

      // Serves both the GET (editor data, reads .draft.revision) and the PATCH
      // retry _triggerImmediateSave dispatches right after (reads .revision).
      _fetchResponse = {
        ok: true,
        status: 200,
        json: async () => ({
          product: { id: "prod-conflict-keep", name: "R", status: "DRAFT" },
          draft: { configSnapshot: { name: "R" }, revision: 3, previewToken: null },
          publishedConfig: null,
          checklist: null,
          hotspotClickCounts: {},
          revision: 4,
        }),
      };
      const result = await getState().keepChangesAfterConflict();
      assert.equal(result.ok, true);
      assert.equal(getState().draftConfig.slug, "y", "local edits are preserved, not discarded");
      assert.equal(getState().autosaveStatus, "saved");
      assert.equal(getState().isDirty, false);
      assert.equal(getState().draftRevision, 4, "advances past the revision that just 409'd");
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

    it("addHotspot creates a floor anchor for floor placement", () => {
      const localId = getState().addHotspot({ x: 1, y: 0, z: 2, anchorMode: "floor" });
      clearTimeout(getState()._autosaveTimer);
      const hotspot = getState().draftConfig.hotspots.find((h) => h.localId === localId);
      assert.equal(hotspot.marker.anchorMode, "floor");
      assert.equal(hotspot.marker.anchor.type, "floor");
      assert.deepEqual(hotspot.marker.anchor.worldPosition, [1, 0, 2]);
    });

    it("addHotspot preserves mesh surface anchor data", () => {
      const anchor = {
        type: "mesh_surface",
        objectPath: "Root[0]/Mesh[0]",
        objectName: "Mesh",
        materialName: "Paint",
        faceIndex: 3,
        localPosition: [0.1, 0.2, 0.3],
        localNormal: [0, 1, 0],
        worldPosition: [1, 2, 3],
        worldNormal: [0, 1, 0],
      };
      const localId = getState().addHotspot({ x: 1, y: 2, z: 3, anchorMode: "surface", anchor });
      clearTimeout(getState()._autosaveTimer);
      const hotspot = getState().draftConfig.hotspots.find((h) => h.localId === localId);
      assert.deepEqual(hotspot.marker.anchor, anchor);
    });

    it("removeHotspot removes by localId", () => {
      const id = getState().addHotspot({ x: 0, y: 0, z: 0 });
      getState().removeHotspot(id);
      assert.equal(getState().draftConfig.hotspots.length, 0);
      assert.equal(getState().undoToast?.labelKey, "undoToast.annotationDeleted");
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

    it("undoHotspot restores hotspot edits", () => {
      const id = getState().addHotspot({ x: 0, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      getState().updateHotspot(id, { title: "Detail A" });
      clearTimeout(getState()._autosaveTimer);
      getState().undoHotspot();
      clearTimeout(getState()._autosaveTimer);
      const hs = getState().draftConfig.hotspots.find((h) => h.localId === id);
      assert.equal(hs.title, "New Hotspot");
    });

    it("global undo history includes hotspot edits with an action label", () => {
      const id = getState().addHotspot({ x: 0, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      getState().updateHotspot(id, { title: "Detail A" });
      clearTimeout(getState()._autosaveTimer);

      assert.equal(getState()._draftUndoStack.at(-1).label, "history.editAnnotation");
      getState().undoDraft();
      clearTimeout(getState()._autosaveTimer);

      assert.equal(getState().draftConfig.hotspots.find((hotspot) => hotspot.localId === id).title, "New Hotspot");
    });

    it("reorderHotspots moves hotspots correctly", () => {
      const a = getState().addHotspot({ x: 0, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      const b = getState().addHotspot({ x: 1, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      getState().reorderHotspots(0, 1);
      clearTimeout(getState()._autosaveTimer);
      const hotspots = getState().draftConfig.hotspots;
      assert.equal(hotspots[0].localId, b);
      assert.equal(hotspots[1].localId, a);
    });

    it("reorderHotspots ignores out-of-range indices without corrupting the draft", () => {
      const a = getState().addHotspot({ x: 0, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      const b = getState().addHotspot({ x: 1, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      const before = getState().draftConfig.hotspots.map(({ localId, displayOrder }) => ({ localId, displayOrder }));

      getState().reorderHotspots(-1, 0);
      clearTimeout(getState()._autosaveTimer);
      assert.deepEqual(
        getState().draftConfig.hotspots.map(({ localId, displayOrder }) => ({ localId, displayOrder })),
        before,
      );
      assert.ok(getState().draftConfig.hotspots.every((hotspot) => hotspot && hotspot.localId));
      assert.deepEqual(getState().draftConfig.hotspots.map((hotspot) => hotspot.localId), [a, b]);

      getState().reorderHotspots(0, 2);
      clearTimeout(getState()._autosaveTimer);
      assert.deepEqual(
        getState().draftConfig.hotspots.map(({ localId, displayOrder }) => ({ localId, displayOrder })),
        before,
      );
    });

    it("undoHotspot restores hotspot order after reorderHotspots", () => {
      const a = getState().addHotspot({ x: 0, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      const b = getState().addHotspot({ x: 1, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      getState().reorderHotspots(0, 1);
      clearTimeout(getState()._autosaveTimer);
      getState().undoHotspot();
      clearTimeout(getState()._autosaveTimer);
      const hotspots = getState().draftConfig.hotspots;
      assert.equal(hotspots[0].localId, a);
      assert.equal(hotspots[1].localId, b);
    });

    it("duplicateHotspot inserts an independent copy right after the source and selects it", () => {
      const a = getState().addHotspot({ x: 1, y: 2, z: 3, anchorMode: "surface" });
      clearTimeout(getState()._autosaveTimer);
      getState().updateHotspot(a, { title: "Handle", action: { type: "open_url", url: "https://x.test" } });
      clearTimeout(getState()._autosaveTimer);

      const copyId = getState().duplicateHotspot(a);
      clearTimeout(getState()._autosaveTimer);
      const hotspots = getState().draftConfig.hotspots;

      assert.equal(hotspots.length, 2);
      assert.equal(hotspots[0].localId, a, "source stays first");
      assert.equal(hotspots[1].localId, copyId, "copy is inserted right after");
      assert.notEqual(copyId, a);
      assert.equal(hotspots[1].id, undefined, "copy has no persisted id");
      assert.equal(hotspots[1].title, "Handle copy");
      assert.equal(hotspots[1].action.url, "https://x.test", "deep fields are cloned");
      assert.equal(getState().selectedHotspotLocalId, copyId);

      // The copy must be independent — mutating it does not touch the source.
      getState().updateHotspot(copyId, { title: "Changed" });
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.hotspots[0].title, "Handle");
    });

    it("duplicateHotspot returns null for an unknown id", () => {
      assert.equal(getState().duplicateHotspot("missing"), null);
    });

    it("startMovingHotspot marks a hotspot as moving and selects it", () => {
      const id = getState().addHotspot({ x: 0, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      getState().selectHotspot(null);
      getState().startMovingHotspot(id);
      assert.equal(getState().movingHotspotLocalId, id);
      assert.equal(getState().selectedHotspotLocalId, id);
    });

    it("stopMovingHotspot clears the moving flag", () => {
      const id = getState().addHotspot({ x: 0, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      getState().startMovingHotspot(id);
      getState().stopMovingHotspot();
      assert.equal(getState().movingHotspotLocalId, null);
    });

    it("selectHotspot and addHotspot clear an in-progress move", () => {
      const id = getState().addHotspot({ x: 0, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      getState().startMovingHotspot(id);
      getState().selectHotspot(id);
      assert.equal(getState().movingHotspotLocalId, null);

      getState().startMovingHotspot(id);
      getState().addHotspot({ x: 1, y: 0, z: 0 });
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().movingHotspotLocalId, null);
    });

    it("repositionHotspot re-anchors a hotspot while preserving its identity and marker style", () => {
      const anchor = {
        type: "mesh_surface",
        objectPath: "Root[0]/Mesh[0]",
        objectName: "Body",
        materialName: "Paint",
        faceIndex: 3,
        localPosition: [0.1, 0.2, 0.3],
        localNormal: [0, 1, 0],
        worldPosition: [1, 2, 3],
        worldNormal: [0, 1, 0],
      };
      const id = getState().addHotspot({ x: 1, y: 2, z: 3, anchorMode: "surface", anchor });
      clearTimeout(getState()._autosaveTimer);
      getState().updateHotspot(id, {
        title: "Seat",
        marker: { ...getState().draftConfig.hotspots[0].marker, style: { color: "#22d3ee", size: "l" } },
      });
      clearTimeout(getState()._autosaveTimer);
      getState().startMovingHotspot(id);

      const newAnchor = { ...anchor, faceIndex: 9, worldPosition: [4, 5, 6], localPosition: [0.4, 0.5, 0.6] };
      getState().repositionHotspot(id, {
        x: 4, y: 5, z: 6,
        normal: [1, 0, 0],
        anchor: newAnchor,
        objectName: "Body",
        materialName: "Paint",
      });
      clearTimeout(getState()._autosaveTimer);

      const hs = getState().draftConfig.hotspots.find((h) => h.localId === id);
      assert.equal(getState().draftConfig.hotspots.length, 1, "no new hotspot is created");
      assert.deepEqual(hs.markerPosition, [4, 5, 6]);
      assert.deepEqual(hs.marker.position, [4, 5, 6]);
      assert.deepEqual(hs.marker.normal, [1, 0, 0]);
      assert.equal(hs.marker.anchorMode, "surface");
      assert.deepEqual(hs.marker.anchor, newAnchor);
      assert.equal(hs.title, "Seat", "unrelated fields preserved");
      assert.deepEqual(hs.marker.style, { color: "#22d3ee", size: "l" }, "marker style preserved");
      assert.deepEqual(hs.focus.target, [4, 5, 6], "focus target follows the marker");
      assert.equal(getState().movingHotspotLocalId, null, "move completes");
      assert.equal(getState().isDirty, true);
    });

    it("repositionHotspot is undoable", () => {
      const id = getState().addHotspot({ x: 1, y: 2, z: 3, anchorMode: "surface" });
      clearTimeout(getState()._autosaveTimer);
      getState().repositionHotspot(id, { x: 9, y: 9, z: 9, normal: [0, 1, 0], anchor: null });
      clearTimeout(getState()._autosaveTimer);
      getState().undoHotspot();
      clearTimeout(getState()._autosaveTimer);
      assert.deepEqual(getState().draftConfig.hotspots[0].markerPosition, [1, 2, 3]);
    });

    it("repositionHotspot ignores an unknown id", () => {
      getState().repositionHotspot("missing", { x: 0, y: 0, z: 0, normal: [0, 1, 0] });
      assert.equal(getState().draftConfig.hotspots.length, 0);
    });

    it("addHotspot frames a back-facing hotspot with the camera outside the model, not through it", () => {
      // Regression test: the old formula added a flat +2 to Z regardless of
      // the normal, so a hotspot on the back face (normal pointing away from
      // the origin in -Z) ended up with a camera position pulled back toward
      // the model instead of away from it.
      const id = getState().addHotspot({ x: 0, y: 0, z: -1, normal: [0, 0, -1] });
      clearTimeout(getState()._autosaveTimer);
      const hotspot = getState().draftConfig.hotspots.find((h) => h.localId === id);
      const [, , cameraZ] = hotspot.focus.cameraPosition;
      // The camera must end up further from the origin (more negative Z)
      // than the marker itself, i.e. behind the back face looking in - not
      // pulled toward/through the model at a less-negative Z.
      assert.ok(cameraZ < -1, `camera should be behind the back face (z < -1), got ${cameraZ}`);
    });

    it("addHotspot frames a front-facing hotspot exactly as before (no regression)", () => {
      const id = getState().addHotspot({ x: 0, y: 0, z: 1, normal: [0, 0, 1] });
      clearTimeout(getState()._autosaveTimer);
      const hotspot = getState().draftConfig.hotspots.find((h) => h.localId === id);
      assert.deepEqual(hotspot.focus.cameraPosition, [0, 0.5, 3.8]);
    });

    it("repositionHotspot preserves a manually-customized focus instead of recomputing it", () => {
      const id = getState().addHotspot({ x: 1, y: 2, z: 3, anchorMode: "surface" });
      clearTimeout(getState()._autosaveTimer);
      getState().updateHotspot(id, {
        focus: {
          ...getState().draftConfig.hotspots[0].focus,
          cameraPosition: [10, 10, 10],
          target: [1, 2, 3],
          customized: true,
        },
      });
      clearTimeout(getState()._autosaveTimer);

      getState().repositionHotspot(id, { x: -5, y: -5, z: -5, normal: [0, 0, -1] });
      clearTimeout(getState()._autosaveTimer);

      const hs = getState().draftConfig.hotspots.find((h) => h.localId === id);
      assert.deepEqual(hs.markerPosition, [-5, -5, -5], "marker still moves");
      assert.deepEqual(hs.focus.cameraPosition, [10, 10, 10], "customized camera position is preserved");
      assert.deepEqual(hs.focus.target, [1, 2, 3], "customized target is preserved, not re-pointed at the new marker");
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

    it("stores the normalized model frame only for the current editor session", () => {
      getState().setModelFrame({ center: [0, 1, 0], size: [2, 2, 0.5] });
      assert.deepEqual(getState().modelFrame, { center: [0, 1, 0], size: [2, 2, 0.5] });

      getState().init("prod-2", { name: "Next", status: "DRAFT" }, { name: "Next" }, null, null);
      assert.equal(getState().modelFrame, null);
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

  describe("hotspot navigation authoring", () => {
    it("defaults hotspot navigation to disabled for existing and new drafts", () => {
      assert.deepEqual(getState().draftConfig.hotspotNavigation, { enabled: false, showNumbers: true });
      getState().init("product-nav", { name: "Nav" }, { hotspots: [] }, null, null);
      assert.deepEqual(getState().draftConfig.hotspotNavigation, { enabled: false, showNumbers: true });
    });

    it("ignores the removed legacy tour mode", () => {
      getState().setEditorMode("settings");
      getState().setEditorMode("tour");
      assert.equal(getState().editorMode, "settings");
    });

    it("stores hotspot navigation settings through the normal autosave config path", () => {
      getState().updateConfig({ hotspotNavigation: { enabled: true, showNumbers: false } });
      clearTimeout(getState()._autosaveTimer);
      assert.deepEqual(getState().draftConfig.hotspotNavigation, { enabled: true, showNumbers: false });
      assert.equal(getState().isDirty, true);
    });

    it("reorderHotspots rewrites displayOrder to match the canonical array order", () => {
      useProductEditorStore.setState({
        draftConfig: {
          ...getState().draftConfig,
          hotspots: [
            { localId: "hs-a", displayOrder: 8 },
            { localId: "hs-b", displayOrder: 3 },
          ],
        },
      });
      getState().reorderHotspots(0, 1);
      clearTimeout(getState()._autosaveTimer);
      assert.deepEqual(
        getState().draftConfig.hotspots.map(({ localId, displayOrder }) => ({ localId, displayOrder })),
        [
          { localId: "hs-b", displayOrder: 0 },
          { localId: "hs-a", displayOrder: 1 },
        ],
      );
    });
  });

  describe("hotspot focus capture", () => {
    it("saves the selected hotspot focus from the current editor camera", () => {
      const localId = getState().addHotspot({ x: 1, y: 2, z: 3 });
      clearTimeout(getState()._autosaveTimer);
      getState().setCurrentCameraState({ position: [7, 8, 9], target: [0.25, 0.5, 0.75] });

      const saved = getState().setSelectedHotspotFocusFromCurrentCamera();
      clearTimeout(getState()._autosaveTimer);

      assert.equal(saved, true);
      const hotspot = getState().draftConfig.hotspots.find((entry) => entry.localId === localId);
      assert.deepEqual(hotspot.focus.cameraPosition, [7, 8, 9]);
      assert.deepEqual(hotspot.focus.target, [0.25, 0.5, 0.75]);
      assert.equal(hotspot.focus.enabled, true);
      assert.equal(hotspot.focus.customized, true);
      assert.equal(getState().isDirty, true);
    });

    it("does not save focus without a selected hotspot or live camera state", () => {
      assert.equal(getState().setSelectedHotspotFocusFromCurrentCamera(), false);

      const localId = getState().addHotspot({ x: 1, y: 2, z: 3 });
      clearTimeout(getState()._autosaveTimer);
      getState().selectHotspot(localId);
      assert.equal(getState().setSelectedHotspotFocusFromCurrentCamera(), false);
    });

    it("undoHotspot restores the previous focus after capture", () => {
      const localId = getState().addHotspot({ x: 1, y: 2, z: 3 });
      clearTimeout(getState()._autosaveTimer);
      const before = getState().draftConfig.hotspots.find((entry) => entry.localId === localId).focus;
      getState().setCurrentCameraState({ position: [7, 8, 9], target: [0.25, 0.5, 0.75] });
      getState().setSelectedHotspotFocusFromCurrentCamera();
      clearTimeout(getState()._autosaveTimer);

      getState().undoHotspot();
      clearTimeout(getState()._autosaveTimer);

      const hotspot = getState().draftConfig.hotspots.find((entry) => entry.localId === localId);
      assert.deepEqual(hotspot.focus, before);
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
      const result = await savePromise;
      assert.deepEqual(result, { ok: true });
      // _doAutosave makes 2 calls: PATCH /draft + POST /validate (checklist refresh)
      assert.equal(_fetchCalls.length, 2, "PATCH /draft + POST /validate calls should have been made");
    });

    it("setEditorMode cycles through all modes correctly", () => {
      for (const mode of ["settings", "asset", "hotspot", "preview"]) {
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

  describe("intro animation", () => {
    it("accepts 'intro' as a valid editor mode", () => {
      getState().setEditorMode("intro");
      assert.equal(getState().editorMode, "intro");
    });

    it("_introReplayCounter starts at 0", () => {
      assert.equal(getState()._introReplayCounter, 0);
    });

    it("replayIntro() increments _introReplayCounter", () => {
      getState().replayIntro();
      assert.equal(getState()._introReplayCounter, 1);
      getState().replayIntro();
      assert.equal(getState()._introReplayCounter, 2);
    });

    it("init() resets _introReplayCounter to current value (does not reset counter)", () => {
      getState().replayIntro();
      getState().init("p2", { name: "X", status: "DRAFT" }, null, null, null);
      // _introReplayCounter is UI-ephemeral — not reset by init (unlike cameraResetCounter)
      // It stays at whatever it was so in-flight Canvas effects finish cleanly
      assert.ok(typeof getState()._introReplayCounter === "number");
    });

    it("init() migrates old introConfig with durationMs to preset-based schema", () => {
      const oldConfig = { enabled: true, durationMs: 1500, startDistanceMultiplier: 2.5 };
      getState().init("p2", { name: "X", status: "DRAFT" }, { introConfig: oldConfig }, null, null);
      const intro = getState().draftConfig.introConfig;
      assert.equal(intro.enabled, true);
      assert.equal(intro.presetId, "dolly_in");
      assert.equal(intro.durationMs, 1500);
      assert.equal(intro.intensity, 1);
      assert.equal(intro.easingId, "smooth");
      assert.equal(intro.directionId, "front");
      assert.equal(intro.startDistanceMultiplier, undefined);
    });

    it("init() migrates disabled old introConfig correctly", () => {
      const oldConfig = { enabled: false, durationMs: 2000, startDistanceMultiplier: 3 };
      getState().init("p2", { name: "X", status: "DRAFT" }, { introConfig: oldConfig }, null, null);
      const intro = getState().draftConfig.introConfig;
      assert.equal(intro.enabled, false);
      assert.equal(intro.presetId, "dolly_in");
    });

    it("init() passes through new-format introConfig unchanged", () => {
      const newConfig = { enabled: true, presetId: "arc_reveal" };
      getState().init("p2", { name: "X", status: "DRAFT" }, { introConfig: newConfig }, null, null);
      const intro = getState().draftConfig.introConfig;
      assert.equal(intro.presetId, "arc_reveal");
      assert.equal(intro.enabled, true);
      assert.equal(intro.durationMs, 2200);
      assert.equal(intro.directionId, "right");
    });

    it("init() leaves introConfig null when snapshot has no introConfig", () => {
      getState().init("p2", { name: "X", status: "DRAFT" }, {}, null, null);
      assert.equal(getState().draftConfig.introConfig, null);
    });
  });

  describe("variant actions", () => {
    it("createEmptyConfig initialises the original color and empty materials", () => {
      assert.equal(getState().draftConfig.colors.length, 1);
      assert.equal(getState().draftConfig.colors[0].id, "original");
      assert.equal(getState().draftConfig.colors[0].preserveOriginal, true);
      assert.deepEqual(getState().draftConfig.materials, []);
      assert.equal(getState().draftConfig.defaultColorId, "original");
      assert.equal(getState().draftConfig.defaultMaterialId, null);
    });

    it("init seeds colors/materials from snapshot", () => {
      const snapshot = {
        name: "Widget",
        colors: [{ id: "color-abc", label: "Red", value: "#ff0000", preserveOriginal: false }],
        materials: [{ id: "mat-xyz", label: "Matte", roughness: 0.8, metalness: 0, preserveOriginal: false }],
        defaultColorId: "color-abc",
        defaultMaterialId: "mat-xyz",
      };
      getState().init("p-seed", { name: "Widget", status: "DRAFT" }, snapshot, null, null);
      assert.equal(getState().draftConfig.colors.length, 2);
      assert.equal(getState().draftConfig.colors[0].id, "original");
      assert.equal(getState().draftConfig.colors[1].id, "color-abc");
      assert.equal(getState().draftConfig.materials[0].id, "mat-xyz");
      assert.equal(getState().draftConfig.defaultColorId, "color-abc");
      assert.equal(getState().draftConfig.defaultMaterialId, "mat-xyz");
    });

    it("setEditorMode accepts variants", () => {
      getState().setEditorMode("variants");
      assert.equal(getState().editorMode, "variants");
    });

    // ── Color actions ─────────────────────────────────────────────────────────

    it("addColor creates a color with correct shape and marks dirty", () => {
      const id = getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      assert.ok(typeof id === "string" && id.startsWith("color-"));
      const colors = getState().draftConfig.colors;
      assert.equal(colors.length, 2);
      assert.equal(colors[0].id, "original");
      assert.equal(colors[1].id, id);
      assert.equal(colors[1].label, "New color");
      assert.equal(colors[1].value, "#ffffff");
      assert.equal(colors[1].preserveOriginal, false);
      assert.equal(getState().isDirty, true);
    });

    it("addColor appends multiple colors", () => {
      getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.colors.length, 3);
    });

    it("updateColor patches a specific color by id", () => {
      const id = getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      getState().updateColor(id, { label: "Sky Blue", value: "#87ceeb" });
      clearTimeout(getState()._autosaveTimer);
      const color = getState().draftConfig.colors.find((c) => c.id === id);
      assert.equal(color.label, "Sky Blue");
      assert.equal(color.value, "#87ceeb");
    });

    it("updateColor ignores unknown id", () => {
      getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      getState().updateColor("color-nonexistent", { label: "Ghost" });
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.colors[1].label, "New color");
    });

    it("removeColor deletes the color by id", () => {
      const id = getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      getState().removeColor(id);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.colors.length, 1);
      assert.equal(getState().draftConfig.colors[0].id, "original");
      assert.equal(getState().undoToast?.labelKey, "undoToast.variantDeleted");
    });

    it("removeColor clears defaultColorId when it matches", () => {
      const id = getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      getState().setDefaultColor(id);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.defaultColorId, id);
      getState().removeColor(id);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.defaultColorId, null);
    });

    it("setDefaultColor sets defaultColorId", () => {
      const id = getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      getState().setDefaultColor(id);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.defaultColorId, id);
    });

    it("setDefaultColor(null) clears defaultColorId", () => {
      const id = getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      getState().setDefaultColor(id);
      clearTimeout(getState()._autosaveTimer);
      getState().setDefaultColor(null);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.defaultColorId, null);
    });

    // ── Material actions ──────────────────────────────────────────────────────

    it("addMaterial creates a material with correct shape and marks dirty", () => {
      const id = getState().addMaterial();
      clearTimeout(getState()._autosaveTimer);
      assert.ok(typeof id === "string" && id.startsWith("mat-"));
      const materials = getState().draftConfig.materials;
      assert.equal(materials.length, 1);
      assert.equal(materials[0].id, id);
      assert.equal(materials[0].label, "New material");
      assert.equal(materials[0].roughness, 0.5);
      assert.equal(materials[0].metalness, 0);
      assert.equal(materials[0].preserveOriginal, false);
      assert.equal(getState().isDirty, true);
    });

    it("updateMaterial patches a specific material by id", () => {
      const id = getState().addMaterial();
      clearTimeout(getState()._autosaveTimer);
      getState().updateMaterial(id, { label: "Polished Metal", roughness: 0.1, metalness: 0.9 });
      clearTimeout(getState()._autosaveTimer);
      const mat = getState().draftConfig.materials.find((m) => m.id === id);
      assert.equal(mat.label, "Polished Metal");
      assert.equal(mat.roughness, 0.1);
      assert.equal(mat.metalness, 0.9);
    });

    it("removeMaterial deletes the material by id", () => {
      const id = getState().addMaterial();
      clearTimeout(getState()._autosaveTimer);
      getState().removeMaterial(id);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.materials.length, 0);
      assert.equal(getState().undoToast?.labelKey, "undoToast.variantDeleted");
    });

    it("removeMaterial clears defaultMaterialId when it matches", () => {
      const id = getState().addMaterial();
      clearTimeout(getState()._autosaveTimer);
      getState().setDefaultMaterial(id);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.defaultMaterialId, id);
      getState().removeMaterial(id);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.defaultMaterialId, null);
    });

    it("setDefaultMaterial sets defaultMaterialId", () => {
      const id = getState().addMaterial();
      clearTimeout(getState()._autosaveTimer);
      getState().setDefaultMaterial(id);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.defaultMaterialId, id);
    });

    it("setDefaultMaterial(null) clears defaultMaterialId", () => {
      const id = getState().addMaterial();
      clearTimeout(getState()._autosaveTimer);
      getState().setDefaultMaterial(id);
      clearTimeout(getState()._autosaveTimer);
      getState().setDefaultMaterial(null);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.defaultMaterialId, null);
    });

    it("variant mutations mark isDirty and schedule autosave", () => {
      getState().addColor();
      assert.equal(getState().isDirty, true);
      assert.ok(getState()._autosaveTimer !== null);
      clearTimeout(getState()._autosaveTimer);
    });

    it("autosave body includes colors and materials", async () => {
      const cid = getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      getState().updateColor(cid, { label: "Ocean", value: "#006994" });
      clearTimeout(getState()._autosaveTimer);
      const mid = getState().addMaterial();
      clearTimeout(getState()._autosaveTimer);
      useProductEditorStore.setState({ _autosaveTimer: null });
      await getState()._doAutosave();
      // _doAutosave makes 2 calls: PATCH /draft + POST /validate (checklist refresh)
      assert.equal(_fetchCalls.length, 2);
      const draftCall = _fetchCalls.find((c) => c.options?.method === "PATCH");
      assert.ok(draftCall, "PATCH draft call should exist");
      const body = JSON.parse(draftCall.options.body);
      assert.equal(body.config.colors[0].id, "original");
      assert.equal(body.config.colors[1].label, "Ocean");
      assert.ok(body.config.materials.some((m) => m.id === mid));
    });

    // ── Draft undo/redo scope (regression) ───────────────────────────────────
    // Color/material/gallery mutations used to skip _draftUndoStack, so the
    // global CanvasToolbar undo button would jump over them and revert an
    // unrelated earlier edit instead.

    it("undoDraft reverts an addColor", () => {
      getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.colors.length, 2);
      getState().undoDraft();
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.colors.length, 1);
    });

    it("undoDraft reverts each variant edit one step at a time", () => {
      getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      const materialId = getState().addMaterial();
      clearTimeout(getState()._autosaveTimer);
      getState().setDefaultMaterial(materialId);
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.colors.length, 2);
      assert.equal(getState().draftConfig.materials.length, 1);
      assert.equal(getState().draftConfig.defaultMaterialId, materialId);

      getState().undoDraft();
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.defaultMaterialId, null);
      assert.equal(getState().draftConfig.materials.length, 1, "setDefaultMaterial undo should not also undo addMaterial");

      getState().undoDraft();
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.materials.length, 0);
      assert.equal(getState().draftConfig.colors.length, 2, "addMaterial undo should not also undo addColor");

      getState().undoDraft();
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.colors.length, 1);
    });

    it("redoDraft restores an undone updateColor", () => {
      const id = getState().addColor();
      clearTimeout(getState()._autosaveTimer);
      getState().updateColor(id, { label: "Ocean" });
      clearTimeout(getState()._autosaveTimer);
      getState().undoDraft();
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.colors.find((c) => c.id === id).label, "New color");
      getState().redoDraft();
      clearTimeout(getState()._autosaveTimer);
      assert.equal(getState().draftConfig.colors.find((c) => c.id === id).label, "Ocean");
    });
  });
});
