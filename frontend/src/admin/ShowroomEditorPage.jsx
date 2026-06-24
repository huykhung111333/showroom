import { Canvas } from "@react-three/fiber";
import { OrbitControls, TransformControls } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Box, ChevronDown, Copy, Ellipsis, Eye, EyeOff, Image, Lock, Maximize2, Minimize2, Package, Plus, Redo2, RefreshCw, Save, Send, Trash2, Undo2, Unlock, Upload } from "lucide-react";
import { Box3 } from "three";
import { AdminError, ConfirmDialog, useToast } from "./AdminCommon";
import {
  cancelUpload,
  completeUpload,
  createProductDraft,
  createUpload,
  getShowroomEditorData,
  loadAdminAssets,
  loadAdminProducts,
  loadUploadCapabilities,
  patchShowroomDraft,
  publishShowroomEditor,
  uploadAssetFile,
  validateShowroomEditor,
} from "./adminApi";
import { ShowroomV2Scene } from "../showroom-v2/ShowroomV2Scene";
import { useShowroomEditorStore } from "../stores/useShowroomEditorStore";
import { FpsCounter } from "../canvas/FpsCounter";

const AUTOSAVE_MS = 1200;

export function ShowroomEditorPage({ showroomId, adminApiKey, onNavigate }) {
  const toast = useToast();
  const [loadState, setLoadState] = useState({ loading: true, error: null });
  const [assets, setAssets] = useState([]);
  const [linkedProducts, setLinkedProducts] = useState([]);
  const [linkedProductsAssetId, setLinkedProductsAssetId] = useState(null);
  const [productsLoading, setProductsLoading] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [publishing, setPublishing] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));
  const [leftPanelTab, setLeftPanelTab] = useState("scene");
  const autosaveRef = useRef(null);
  const objectRefs = useRef(new Map());
  const modelRefs = useRef(new Map());
  const orbitRef = useRef(null);
  const viewportRef = useRef(null);

  const store = useShowroomEditorStore();
  const config = store.draftConfig;
  const placements = config.placements ?? [];
  const selectedPlacement = placements.find((placement) => placement.id === store.selectedPlacementId) ?? null;
  const selectedObject = selectedPlacement ? objectRefs.current.get(selectedPlacement.id) : null;
  const selectedModel = selectedPlacement ? modelRefs.current.get(selectedPlacement.id) : null;

  useEffect(() => {
    function syncFullscreen() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const [editorData, modelAssets] = await Promise.all([
          getShowroomEditorData(showroomId, adminApiKey, { signal: controller.signal }),
          loadAdminAssets(adminApiKey, { kind: "MODEL", status: "READY", signal: controller.signal }),
        ]);
        store.init(showroomId, editorData.showroom, editorData.draft, editorData.checklist);
        setAssets(modelAssets);
        setLoadState({ loading: false, error: null });
      } catch (error) {
        if (error.name !== "AbortError") setLoadState({ loading: false, error });
      }
    }
    load();
    return () => controller.abort();
  }, [adminApiKey, showroomId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!selectedPlacement?.assetId) return;
    const controller = new AbortController();
    loadAdminProducts(adminApiKey, {
      status: "PUBLISHED",
      assetId: selectedPlacement.assetId,
      signal: controller.signal,
    })
      .then((products) => {
        setLinkedProducts(products);
        setLinkedProductsAssetId(selectedPlacement.assetId);
      })
      .catch(() => {
        setLinkedProducts([]);
        setLinkedProductsAssetId(selectedPlacement.assetId);
      });
    return () => controller.abort();
  }, [adminApiKey, selectedPlacement?.assetId]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key !== "Escape") return;
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      store.selectPlacement(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [store]);

  useEffect(() => {
    if (!store.isDirty) return;
    if (autosaveRef.current) window.clearTimeout(autosaveRef.current);
    autosaveRef.current = window.setTimeout(() => {
      void saveDraft(false);
    }, AUTOSAVE_MS);
    return () => window.clearTimeout(autosaveRef.current);
  }, [store.isDirty, config]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveDraft(showToast = true) {
    if (!store.showroomId) return false;
    store.setAutosaveStatus("saving");
    setSaveError(null);
    try {
      const body = await patchShowroomDraft(store.showroomId, config, store.draftVersion, adminApiKey);
      store.markSaved(body);
      if (showToast) toast?.("Showroom saved.");
      return true;
    } catch (error) {
      store.setAutosaveStatus(error.status === 409 ? "conflict" : "error");
      setSaveError(error);
      return false;
    }
  }

  async function publish() {
    setPublishing(true);
    setSaveError(null);
    try {
      if (store.isDirty && !(await saveDraft(false))) return;
      const checklist = await validateShowroomEditor(showroomId, adminApiKey);
      store.setChecklist(checklist);
      if (!checklist.valid) {
        setSaveError(new Error(checklist.errors.map((item) => item.message).join("; ")));
        return;
      }
      const updated = await publishShowroomEditor(showroomId, adminApiKey);
      store.init(showroomId, updated, updated.draft, checklist);
      toast?.("Showroom published.");
    } catch (error) {
      setSaveError(error);
    } finally {
      setPublishing(false);
    }
  }

  function setTransformFromObject() {
    if (!selectedPlacement || selectedPlacement.editorLocked) return;
    const object = objectRefs.current.get(selectedPlacement.id);
    if (!object) return;
    store.updatePlacement(selectedPlacement.id, {
      position: object.position.toArray(),
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
      scale: object.scale.toArray(),
    }, "Transform placement");
  }

  function placeSelectedOnFloor() {
    if (!selectedPlacement || selectedPlacement.editorLocked || !selectedObject || !selectedModel) return;
    const box = computeObjectBox(selectedModel);
    if (!box) return;
    const nextY = selectedObject.position.y - box.min.y;
    store.updatePlacement(selectedPlacement.id, {
      position: [
        selectedObject.position.x,
        roundTransform(nextY),
        selectedObject.position.z,
      ],
    }, "Place placement on floor");
  }

  async function toggleFullscreen() {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    await viewportRef.current?.requestFullscreen?.();
  }

  function previewUrl() {
    const token = store.showroomMeta?.draft?.previewToken;
    const slug = token ? showroomId : (config.slug || showroomId);
    return `/showrooms/${encodeURIComponent(slug)}${token ? `?preview=${encodeURIComponent(token)}` : ""}`;
  }

  function back() {
    if (store.isDirty) {
      setConfirmLeave(true);
      return;
    }
    onNavigate("/admin/showrooms");
  }

  async function refreshLinkedProducts() {
    if (!selectedPlacement?.assetId) return;
    setProductsLoading(true);
    try {
      setLinkedProducts(await loadAdminProducts(adminApiKey, {
        status: "PUBLISHED",
        assetId: selectedPlacement.assetId,
      }));
      setLinkedProductsAssetId(selectedPlacement.assetId);
    } catch (error) {
      setSaveError(error);
    } finally {
      setProductsLoading(false);
    }
  }

  async function createProductForPlacement() {
    if (!selectedPlacement?.assetId) return;
    const suggestedName = selectedPlacement.instanceLabel || selectedPlacement.asset?.metadata?.name || "New product";
    const name = window.prompt("Product name:", suggestedName);
    if (!name?.trim()) return;

    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setSaveError(new Error("The browser blocked the product editor tab. Allow popups and try again."));
      return;
    }
    popup.document.title = "Creating product…";
    popup.document.body.textContent = "Creating product…";

    try {
      const created = await createProductDraft(name.trim(), adminApiKey, {
        modelAssetId: selectedPlacement.assetId,
      });
      popup.location.href = `${created.editorUrl}?closeOnPublish=1`;
    } catch (error) {
      popup.close();
      setSaveError(error);
    }
  }

  if (loadState.loading) {
    return <div className="v2-editor-loading"><p className="admin-muted">Loading showroom editor...</p></div>;
  }

  if (loadState.error) {
    return (
      <div className="v2-editor-loading">
        <AdminError error={loadState.error} />
        <button type="button" className="v2-toolbar-btn" onClick={() => onNavigate("/admin/showrooms")}>Back</button>
      </div>
    );
  }

  return (
    <div className="v2-editor-shell">
      {confirmLeave && (
        <ConfirmDialog
          title="Leave without saving?"
          description="Unsaved showroom changes will be lost."
          confirmLabel="Leave"
          confirmVariant="danger"
          onConfirm={() => onNavigate("/admin/showrooms")}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
      <header className="v2-editor-topbar">
        <button type="button" className="v2-toolbar-btn" onClick={back}><ArrowLeft size={15} /> Back</button>
        <div className="v2-editor-title">
          <strong>{config.name || "Untitled showroom"}</strong>
          <span>{store.autosaveStatus === "saving" ? "Saving..." : store.autosaveStatus === "conflict" ? "Version conflict" : store.isDirty ? "Unsaved changes" : "Saved"}</span>
        </div>
        <a className="v2-toolbar-btn" href={previewUrl()} target="_blank" rel="noreferrer">Preview</a>
        <button type="button" className="v2-toolbar-btn" onClick={() => saveDraft(true)} disabled={store.autosaveStatus === "saving"}>
          <Save size={15} /> Save
        </button>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={publish} disabled={publishing}>
          <Send size={15} /> {publishing ? "Publishing..." : "Publish"}
        </button>
      </header>

      {saveError && (
        <div className="v2-save-error" role="alert">
          <AdminError error={saveError} />
          <button type="button" className="v2-save-error-dismiss" onClick={() => setSaveError(null)} aria-label="Dismiss error">x</button>
        </div>
      )}

      <div className="v2-body">
        <aside className="v2-sidebar" aria-label="Showroom assets and scene">
          <ScenePanel
            adminApiKey={adminApiKey}
            assets={assets}
            tab={leftPanelTab}
            onTabChange={setLeftPanelTab}
            onAssetsChange={setAssets}
            placements={placements}
            selectedPlacementId={store.selectedPlacementId}
            onAddAsset={store.addPlacement}
            onDuplicate={store.duplicatePlacement}
            onRemove={store.removePlacement}
            onSelect={store.selectPlacement}
            onToggleLock={(id, editorLocked) => store.updatePlacement(id, { editorLocked }, editorLocked ? "Lock placement" : "Unlock placement")}
            onToggleVisible={(id, visible) => store.updatePlacement(id, { visible }, "Toggle placement")}
          />
        </aside>
        <main className="v2-viewport" ref={viewportRef}>
          <FloatingCanvasToolbar
            canRedo={store.redoStack.length > 0}
            canUndo={store.undoStack.length > 0}
            isFullscreen={isFullscreen}
            onFullscreen={toggleFullscreen}
            onRedo={store.redo}
            onUndo={store.undo}
          />
          <div className="v2-editor-fps" title="Canvas rendering frames per second">
            <FpsCounter />
          </div>
          <Canvas
            dpr={1}
            shadows
            camera={{ position: config.startCamera?.position ?? [5, 4, 7], fov: config.startCamera?.fov ?? 50 }}
            onPointerMissed={() => store.selectPlacement(null)}
          >
            <ShowroomV2Scene
              showroom={config}
              placements={placements}
              mode="editor"
              selectedPlacementId={store.selectedPlacementId}
              hoveredPlacementId={store.hoveredPlacementId}
              onPlacementClick={store.selectPlacement}
              onPlacementHover={store.setHoveredPlacement}
              onPlacementObjectRef={(id, object) => {
                if (object) objectRefs.current.set(id, object);
                else objectRefs.current.delete(id);
              }}
              onPlacementModelRef={(id, object) => {
                if (object) modelRefs.current.set(id, object);
                else modelRefs.current.delete(id);
              }}
            >
              {selectedObject && !selectedPlacement?.editorLocked && (
                <TransformControls
                  object={selectedObject}
                  mode="translate"
                  onMouseDown={() => { if (orbitRef.current) orbitRef.current.enabled = false; }}
                  onMouseUp={() => {
                    if (orbitRef.current) orbitRef.current.enabled = true;
                    setTransformFromObject();
                  }}
                />
              )}
            </ShowroomV2Scene>
            <OrbitControls ref={orbitRef} makeDefault />
          </Canvas>
          <CanvasGuidance
            empty={placements.length === 0}
            onBrowseAssets={() => setLeftPanelTab("assets")}
          />
          <div className="v2-statusbar">
            <span>{placements.length} placements</span>
            <span className="v2-statusbar-sep" />
            <span>{config.spaceType?.replaceAll("_", " ")}</span>
          </div>
        </main>
        <aside className="v2-inspector" aria-label="Showroom inspector">
          <Inspector
            config={config}
            placement={selectedPlacement}
            linkedProducts={selectedPlacement?.assetId === linkedProductsAssetId ? linkedProducts : []}
            productsLoading={productsLoading}
            checklist={store.checklist}
            onConfig={store.updateConfig}
            onRoom={store.updateRoomConfig}
            onLighting={store.updateLightingConfig}
            onPlacement={(patch) => selectedPlacement && store.updatePlacement(selectedPlacement.id, patch)}
            onUnlockPlacement={() => selectedPlacement && store.updatePlacement(selectedPlacement.id, { editorLocked: false }, "Unlock placement")}
            onCreateProduct={createProductForPlacement}
            onRefreshProducts={refreshLinkedProducts}
            onPlaceOnFloor={placeSelectedOnFloor}
            canPlaceOnFloor={Boolean(selectedPlacement && !selectedPlacement.editorLocked && selectedObject && selectedModel)}
          />
        </aside>
      </div>
    </div>
  );
}

function FloatingCanvasToolbar({ canRedo, canUndo, isFullscreen, onFullscreen, onRedo, onUndo }) {
  return (
    <div className="v2-floating-toolbar" role="toolbar" aria-label="Canvas tools">
      <button type="button" className="v2-floating-tool" disabled={!canUndo} onClick={onUndo} title="Undo" aria-label="Undo">
        <Undo2 size={15} aria-hidden="true" />
      </button>
      <button type="button" className="v2-floating-tool" disabled={!canRedo} onClick={onRedo} title="Redo" aria-label="Redo">
        <Redo2 size={15} aria-hidden="true" />
      </button>
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="v2-floating-tool"
        onClick={onFullscreen}
        title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
        aria-label={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
      >
        {isFullscreen ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
      </button>
    </div>
  );
}

function CanvasGuidance({ empty, onBrowseAssets }) {
  if (empty) {
    return (
      <div className="v2-canvas-empty">
        <div className="v2-canvas-empty-icon"><Box size={22} /></div>
        <strong>Start building your showroom</strong>
        <span>Add a 3D model from the asset library, then position it in the scene.</span>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={onBrowseAssets}>
          <Plus size={14} /> Browse assets
        </button>
      </div>
    );
  }
  return (
    <div className="v2-canvas-hint" aria-hidden="true">
      Drag to orbit <span /> Scroll to zoom <span /> Click object to select
    </div>
  );
}

function ScenePanel({
  adminApiKey,
  assets,
  tab,
  onTabChange,
  placements,
  selectedPlacementId,
  onAddAsset,
  onAssetsChange,
  onDuplicate,
  onRemove,
  onSelect,
  onToggleLock,
  onToggleVisible,
}) {
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => `${asset.key} ${asset.metadata?.name ?? ""}`.toLowerCase().includes(normalizedQuery));
  }, [assets, normalizedQuery]);
  const filteredPlacements = useMemo(() => {
    return placements.filter((placement) =>
      `${placement.instanceLabel ?? ""} ${placement.asset?.key ?? ""}`.toLowerCase().includes(normalizedQuery),
    );
  }, [placements, normalizedQuery]);
  const sourceCount = tab === "scene" ? placements.length : assets.length;

  return (
    <div className="v2-panel">
      <div className="v2-panel-tabs">
        <button type="button" className={tab === "scene" ? "active" : ""} onClick={() => { onTabChange("scene"); setQuery(""); }}><Box size={14} /> Scene</button>
        <button type="button" className={tab === "assets" ? "active" : ""} onClick={() => { onTabChange("assets"); setQuery(""); }}><Plus size={14} /> Assets</button>
      </div>
      {sourceCount >= 5 && (
        <label className="v2-panel-search">
          <input
            type="search"
            aria-label={`Search ${tab === "scene" ? "placements" : "assets"}`}
            placeholder={tab === "scene" ? "Search placements..." : "Search assets..."}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      )}
      {tab === "scene" ? (
        <div className="v2-outliner">
          <button
            type="button"
            className={`v2-tree-root${selectedPlacementId == null ? " selected" : ""}`}
            onClick={() => onSelect(null)}
          >
            <Box size={15} />
            <span>
              <strong>Showroom</strong>
              <small>General settings</small>
            </span>
          </button>
          <div className="v2-tree-heading"><span>Placements ({placements.length})</span></div>
          {filteredPlacements.map((placement) => (
            <div key={placement.id} className={`v2-tree-row${selectedPlacementId === placement.id ? " selected" : ""}${placement.editorLocked ? " v2-tree-row--locked" : ""}`}>
              <button type="button" className="v2-tree-select" onClick={() => onSelect(placement.id)}>
                <span className="v2-tree-label" title={placement.instanceLabel || placement.asset?.key}>
                  {placement.instanceLabel || placement.asset?.key}
                </span>
                <span className="v2-tree-meta">
                  {placement.isInteractive === false
                    ? <span className="v2-placement-badge v2-placement-badge--background"><Image size={10} /> Decoration</span>
                    : <span className={`v2-placement-badge ${placement.linkedProductId ? "v2-placement-badge--interactive" : "v2-placement-badge--warn"}`}><Package size={10} /> {placement.linkedProductId ? "Product" : "No product"}</span>}
                  {placement.editorLocked && <span className="v2-placement-badge v2-placement-badge--lock"><Lock size={10} /> Locked</span>}
                </span>
              </button>
              <button type="button" aria-label="Toggle placement visibility" onClick={() => onToggleVisible(placement.id, placement.visible === false)}>
                {placement.visible === false ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
              <button
                type="button"
                aria-label={placement.editorLocked ? "Unlock placement" : "Lock placement"}
                title={placement.editorLocked ? "Unlock transform" : "Lock transform"}
                onClick={() => onToggleLock(placement.id, !placement.editorLocked)}
              >
                {placement.editorLocked ? <Lock size={13} /> : <Unlock size={13} />}
              </button>
              <PlacementActionMenu
                placementLabel={placement.instanceLabel || placement.asset?.key || "placement"}
                onDuplicate={() => onDuplicate(placement.id)}
                onRemove={() => onRemove(placement.id)}
              />
            </div>
          ))}
          {placements.length === 0 && (
            <div className="v2-panel-empty">
              <Box size={20} />
              <strong>No placements yet</strong>
              <span>Add a model asset to start composing the scene.</span>
              <button type="button" className="v2-toolbar-btn" onClick={() => onTabChange("assets")}>
                <Plus size={13} /> Browse assets
              </button>
            </div>
          )}
          {placements.length > 0 && filteredPlacements.length === 0 && (
            <p className="v2-panel-msg">No placements match “{query}”.</p>
          )}
        </div>
      ) : (
        <>
          <ShowroomAssetUpload
            adminApiKey={adminApiKey}
            onUploaded={(asset) => {
              onAssetsChange((current) => upsertAsset(current, asset));
              onAddAsset(asset);
              onTabChange("scene");
            }}
          />
          <ul className="v2-product-list">
            {filteredAssets.map((asset) => (
              <li key={asset.id} className="v2-library-item">
                <div className="v2-library-thumb">{(asset.metadata?.name || asset.key || "A").slice(0, 1).toUpperCase()}</div>
                <div className="v2-library-meta">
                  <strong title={asset.metadata?.name || asset.key}>{asset.metadata?.name || asset.key?.split("/").at(-1)}</strong>
                  <span title={asset.key}>{asset.status} | {asset.key}</span>
                </div>
                <button type="button" className="v2-toolbar-btn" onClick={() => { onAddAsset(asset); onTabChange("scene"); }}><Plus size={13} /> Add</button>
              </li>
            ))}
            {filteredAssets.length === 0 && <p className="v2-panel-msg">No ready model assets found.</p>}
          </ul>
        </>
      )}
    </div>
  );
}

function PlacementActionMenu({ placementLabel, onDuplicate, onRemove }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function closeOnOutside(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    function closeOnEscape(event) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOnOutside);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function run(action) {
    setOpen(false);
    action();
  }

  return (
    <div className="v2-row-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={`More actions for ${placementLabel}`}
        aria-expanded={open}
        aria-haspopup="menu"
        title="More actions"
        onClick={() => setOpen((value) => !value)}
      >
        <Ellipsis size={15} />
      </button>
      {open && (
        <div className="v2-row-menu-popover" role="menu">
          <button type="button" role="menuitem" onClick={() => run(onDuplicate)}>
            <Copy size={13} /> Duplicate
          </button>
          <button type="button" role="menuitem" className="danger" onClick={() => run(onRemove)}>
            <Trash2 size={13} /> Remove
          </button>
        </div>
      )}
    </div>
  );
}

function ShowroomAssetUpload({ adminApiKey, onUploaded }) {
  const inputRef = useRef(null);
  const controllerRef = useRef(null);
  const [capabilities, setCapabilities] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [upload, setUpload] = useState({
    file: null,
    phase: "idle",
    progress: 0,
    asset: null,
    error: null,
  });

  useEffect(() => {
    const controller = new AbortController();
    loadUploadCapabilities(adminApiKey, { signal: controller.signal })
      .then(setCapabilities)
      .catch((error) => {
        if (error.name !== "AbortError") setUpload((current) => ({ ...current, error }));
      });
    return () => controller.abort();
  }, [adminApiKey]);

  const busy = ["creating", "uploading", "validating"].includes(upload.phase);
  const uploadUnavailable = Boolean(capabilities && !capabilities.directUpload);
  const dropzoneDisabled = busy || uploadUnavailable;
  const extension = upload.file ? fileExtension(upload.file.name) : "";
  const invalidType = Boolean(upload.file && ![".glb", ".gltf"].includes(extension));
  const tooLarge = Boolean(
    upload.file &&
    capabilities?.maxBytesByKind?.MODEL &&
    upload.file.size > capabilities.maxBytesByKind.MODEL,
  );

  function selectFile(file) {
    if (!file) return;
    setUpload({ file, phase: "idle", progress: 0, asset: null, error: null });
  }

  async function startUpload() {
    if (!upload.file || invalidType || tooLarge || busy || !capabilities?.directUpload) return;
    const file = upload.file;
    const extension = fileExtension(file.name);
    const stem = sanitizeAssetStem(file.name.slice(0, -extension.length));
    const key = `models/${stem || "model"}-${Date.now()}${extension}`;
    const controller = new AbortController();
    controllerRef.current = controller;

    setUpload((current) => ({ ...current, phase: "creating", progress: 0, asset: null, error: null }));
    try {
      const prepared = await createUpload({
        key,
        kind: "MODEL",
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: modelContentType(extension),
        name: stem || "Model",
      }, adminApiKey);
      setUpload((current) => ({ ...current, phase: "uploading", asset: prepared.asset }));
      await uploadAssetFile(prepared.upload, file, {
        signal: controller.signal,
        onProgress: (progress) => setUpload((current) => ({ ...current, progress })),
      });
      setUpload((current) => ({ ...current, phase: "validating", progress: 100 }));
      const completed = await completeUpload(prepared.asset.id, adminApiKey);
      if (completed.status !== "READY") {
        setUpload((current) => ({ ...current, phase: "invalid", asset: completed }));
        return;
      }
      setUpload({ file: null, phase: "ready", progress: 100, asset: completed, error: null });
      onUploaded(completed);
    } catch (error) {
      if (error.name !== "AbortError") {
        setUpload((current) => ({ ...current, phase: "failed", error }));
      }
    } finally {
      controllerRef.current = null;
    }
  }

  async function cancel() {
    controllerRef.current?.abort();
    if (upload.asset) {
      try {
        await cancelUpload(upload.asset.id, adminApiKey);
      } catch {
        // The upload request may not have created an asset yet.
      }
    }
    setUpload({ file: null, phase: "cancelled", progress: 0, asset: null, error: null });
  }

  return (
    <section className="v2-inline-upload" aria-label="Upload local model">
      <div
        className={`v2-dropzone${dragging ? " v2-dropzone--over" : ""}${dropzoneDisabled ? " v2-dropzone--disabled" : ""}`}
        role="button"
        tabIndex={dropzoneDisabled ? -1 : 0}
        aria-disabled={dropzoneDisabled}
        onClick={() => !dropzoneDisabled && inputRef.current?.click()}
        onKeyDown={(event) => {
          if (!dropzoneDisabled && (event.key === "Enter" || event.key === " ")) inputRef.current?.click();
        }}
        onDragOver={(event) => { event.preventDefault(); if (!dropzoneDisabled) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!dropzoneDisabled) selectFile(event.dataTransfer.files?.[0]);
        }}
      >
        <Upload size={20} />
        <strong>{upload.file ? upload.file.name : "Drop a local 3D model"}</strong>
        <span className="v2-dropzone-sub">GLB or GLTF · click to browse</span>
        <input
          ref={inputRef}
          hidden
          type="file"
          accept=".glb,.gltf"
          disabled={dropzoneDisabled}
          onChange={(event) => {
            selectFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
      </div>
      {uploadUnavailable && (
        <div className="v2-upload-unavailable">
          <span>Direct upload is unavailable with the {capabilities.provider} storage provider.</span>
          <a className="v2-toolbar-btn" href="/admin/assets/upload" target="_blank" rel="noreferrer">
            Open Asset Upload
          </a>
        </div>
      )}
      {invalidType && <p className="v2-panel-msg v2-panel-msg--error">Choose a .glb or .gltf file.</p>}
      {tooLarge && <p className="v2-panel-msg v2-panel-msg--error">File exceeds the configured model size limit.</p>}
      {upload.error && <AdminError error={upload.error} />}
      {busy && <progress max="100" value={upload.progress} />}
      {upload.file && (
        <div className="v2-inline-upload-actions">
          <button type="button" className="v2-toolbar-btn" disabled={invalidType || tooLarge || busy || !capabilities?.directUpload} onClick={startUpload}>
            {busy ? `${upload.phase}…` : "Upload and add"}
          </button>
          <button type="button" className="v2-toolbar-btn" onClick={busy ? cancel : () => setUpload({ file: null, phase: "idle", progress: 0, asset: null, error: null })}>
            {busy ? "Cancel" : "Clear"}
          </button>
        </div>
      )}
      {upload.phase === "invalid" && <p className="v2-panel-msg v2-panel-msg--error">Upload completed, but model validation failed.</p>}
    </section>
  );
}

function Inspector({
  config,
  placement,
  linkedProducts,
  productsLoading,
  checklist,
  onConfig,
  onRoom,
  onLighting,
  onPlacement,
  onUnlockPlacement,
  onPlaceOnFloor,
  onCreateProduct,
  onRefreshProducts,
  canPlaceOnFloor,
}) {
  const [openSections, setOpenSections] = useState({
    basic: true,
    space: true,
    lighting: false,
    readiness: false,
    identity: true,
    product: false,
    transform: true,
  });

  function toggleSection(id) {
    setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  }

  const roomSummary = `${config.spaceType === "BOUNDED_ROOM" ? "Bounded room" : "Infinite studio"} · ${config.roomConfig?.width ?? 12} × ${config.roomConfig?.depth ?? 12}`;
  const roleSummary = placement?.isInteractive === false ? "Decoration" : "Product";

  return (
    <div className="v2-panel">
      <h2 className="v2-inspector-title">{placement ? placement.instanceLabel || "Placement" : "Showroom Inspector"}</h2>
      {!placement ? (
        <>
          <InspectorSection
            id="basic"
            title="Basic information"
            summary={config.slug || "Name and slug"}
            open={openSections.basic}
            onToggle={toggleSection}
          >
            <Field label="Name" value={config.name} onChange={(name) => onConfig({ name })} />
            <Field label="Slug" value={config.slug} onChange={(slug) => onConfig({ slug })} />
          </InspectorSection>
          <InspectorSection
            id="space"
            title="Space"
            summary={roomSummary}
            open={openSections.space}
            onToggle={toggleSection}
          >
            <label className="v2-prop-group">
              <span>Space type</span>
              <select value={config.spaceType ?? "INFINITE_STUDIO"} onChange={(event) => onConfig({ spaceType: event.target.value })}>
                <option value="INFINITE_STUDIO">Infinite studio</option>
                <option value="BOUNDED_ROOM">Bounded room</option>
              </select>
            </label>
            <NumberField label="Room width" value={config.roomConfig?.width ?? 12} onChange={(width) => onRoom({ width })} />
            <NumberField label="Room depth" value={config.roomConfig?.depth ?? 12} onChange={(depth) => onRoom({ depth })} />
            <NumberField label="Walk speed" value={config.roomConfig?.walkSpeed ?? 3} onChange={(walkSpeed) => onRoom({ walkSpeed })} />
          </InspectorSection>
          <InspectorSection
            id="lighting"
            title="Lighting"
            summary={`Ambient ${config.lightingConfig?.ambientIntensity ?? 0.8} · Key ${config.lightingConfig?.dirIntensity ?? 1.2}`}
            open={openSections.lighting}
            onToggle={toggleSection}
          >
            <NumberField label="Ambient light" value={config.lightingConfig?.ambientIntensity ?? 0.8} step={0.05} onChange={(ambientIntensity) => onLighting({ ambientIntensity })} />
            <NumberField label="Key light" value={config.lightingConfig?.dirIntensity ?? 1.2} step={0.05} onChange={(dirIntensity) => onLighting({ dirIntensity })} />
          </InspectorSection>
          <InspectorSection
            id="readiness"
            title="Publish readiness"
            summary={checklist?.valid ? "Ready to publish" : `${checklist?.errors?.length ?? 0} blocking issues`}
            tone={checklist?.valid ? "success" : "warning"}
            open={openSections.readiness}
            onToggle={toggleSection}
          >
            <Checklist checklist={checklist} />
          </InspectorSection>
        </>
      ) : (
        <>
          <InspectorSection
            id="identity"
            title="Identity & role"
            summary={roleSummary}
            open={openSections.identity}
            onToggle={toggleSection}
          >
            <Field label="Label" value={placement.instanceLabel ?? ""} onChange={(instanceLabel) => onPlacement({ instanceLabel })} />
            <label className="v2-prop-group">
              <span>Placement role</span>
              <select
                value={placement.isInteractive === false ? "DECORATION" : "PRODUCT"}
                onChange={(event) => {
                  const decoration = event.target.value === "DECORATION";
                  onPlacement(decoration
                    ? { isInteractive: false, linkedProductId: null }
                    : { isInteractive: true });
                }}
              >
                <option value="PRODUCT">Product — opens a modal</option>
                <option value="DECORATION">Decoration — visual only</option>
              </select>
            </label>
          </InspectorSection>
          {placement.isInteractive !== false && (
            <InspectorSection
              id="product"
              title="Product link"
              summary={placement.linkedProductId ? "Published product linked" : "No product linked"}
              tone={placement.linkedProductId ? "success" : "warning"}
              open={openSections.product}
              onToggle={toggleSection}
            >
              <div className="v2-product-link-row">
                <label className="v2-prop-group">
                  <span>Product modal</span>
                  <select value={placement.linkedProductId ?? ""} onChange={(event) => onPlacement({ linkedProductId: event.target.value || null })}>
                    <option value="">No modal</option>
                    {linkedProducts.map((product) => (
                      <option key={product.id} value={product.id}>{product.name}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="v2-icon-btn"
                  aria-label="Refresh published products"
                  title="Refresh published products"
                  disabled={productsLoading}
                  onClick={onRefreshProducts}
                >
                  <RefreshCw size={14} className={productsLoading ? "v2-spin" : ""} />
                </button>
              </div>
              {linkedProducts.length === 0 && (
                <div className="v2-panel-msg">
                  <p>No published product uses this model yet.</p>
                  <button type="button" className="v2-toolbar-btn" onClick={onCreateProduct}>
                    <Plus size={13} /> Create product from asset
                  </button>
                </div>
              )}
            </InspectorSection>
          )}
          {placement.editorLocked ? (
            <LockedTransformSummary placement={placement} onUnlock={onUnlockPlacement} />
          ) : (
            <InspectorSection
              id="transform"
              title="Transform"
              summary={formatVectorSummary(placement.position)}
              open={openSections.transform}
              onToggle={toggleSection}
            >
              <VectorField label="Position" value={placement.position} onChange={(position) => onPlacement({ position })} />
              <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" disabled={!canPlaceOnFloor} onClick={onPlaceOnFloor}>
                Place on floor
              </button>
              <VectorField label="Rotation" value={placement.rotation} step={0.05} onChange={(rotation) => onPlacement({ rotation })} />
              <VectorField label="Scale" value={placement.scale} step={0.05} onChange={(scale) => onPlacement({ scale })} />
            </InspectorSection>
          )}
        </>
      )}
    </div>
  );
}

function InspectorSection({ id, title, summary, tone, open, onToggle, children }) {
  const contentId = `v2-inspector-${id}`;
  return (
    <section className={`v2-inspector-group${open ? " is-open" : ""}`}>
      <button
        type="button"
        className="v2-inspector-group-header"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => onToggle(id)}
      >
        <span>
          <strong>{title}</strong>
          <small className={tone ? `is-${tone}` : ""}>{summary}</small>
        </span>
        <ChevronDown size={15} />
      </button>
      {open && <div className="v2-inspector-group-body" id={contentId}>{children}</div>}
    </section>
  );
}

function LockedTransformSummary({ placement, onUnlock }) {
  return (
    <section className="v2-inspector-group v2-locked-transform">
      <div className="v2-locked-transform-header">
        <span>
          <strong>Transform</strong>
          <small><Lock size={11} /> Locked</small>
        </span>
        <button type="button" className="v2-toolbar-btn" onClick={onUnlock}>
          <Unlock size={13} /> Unlock transform
        </button>
      </div>
      <dl>
        <div><dt>Position</dt><dd>{formatVectorSummary(placement.position)}</dd></div>
        <div><dt>Rotation</dt><dd>{formatVectorSummary(placement.rotation)}</dd></div>
        <div><dt>Scale</dt><dd>{formatVectorSummary(placement.scale)}</dd></div>
      </dl>
    </section>
  );
}

function Field({ label, value, onChange }) {
  return (
    <label className="v2-prop-group">
      <span>{label}</span>
      <input value={value ?? ""} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

function NumberField({ label, value, onChange, step = 0.1 }) {
  return (
    <label className="v2-prop-group">
      <span>{label}</span>
      <input type="number" step={step} value={value ?? 0} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function VectorField({ label, value = [0, 0, 0], onChange, step = 0.1, disabled = false }) {
  const vector = Array.isArray(value) ? value : [0, 0, 0];
  return (
    <fieldset className="v2-inspector-section">
      <legend>{label}</legend>
      {["X", "Y", "Z"].map((axis, index) => (
        <label key={axis} className="v2-prop-group">
          <span>{axis}</span>
          <input
            type="number"
            disabled={disabled}
            step={step}
            value={Number(vector[index] ?? 0)}
            onChange={(event) => {
              const next = [...vector];
              next[index] = Number(event.target.value);
              onChange(next);
            }}
          />
        </label>
      ))}
    </fieldset>
  );
}

function Checklist({ checklist }) {
  if (!checklist) return null;
  return (
    <div className="v2-checklist-content">
      {checklist.valid ? <p className="pe-success">Ready to publish</p> : <p className="pe-error-summary">{checklist.errors?.length ?? 0} blocking issues</p>}
      {(checklist.errors ?? []).map((item) => <p key={`${item.code}-${item.field}`} className="pe-checklist-item pe-checklist-item--error">{item.message}</p>)}
      {(checklist.warnings ?? []).slice(0, 5).map((item) => <p key={`${item.code}-${item.field}`} className="pe-checklist-item pe-checklist-item--warning">{item.message}</p>)}
    </div>
  );
}

function computeObjectBox(object) {
  if (!object) return null;
  object.updateWorldMatrix?.(true, true);
  const box = new Box3().setFromObject(object);
  return box.isEmpty() ? null : box;
}

function roundTransform(value) {
  return Number(value.toFixed(4));
}

function formatVectorSummary(value) {
  const vector = Array.isArray(value) ? value : [0, 0, 0];
  return vector.map((number) => Number(number ?? 0).toFixed(2)).join(", ");
}

function upsertAsset(assets, asset) {
  return [...assets.filter((item) => item.id !== asset.id), asset];
}

function fileExtension(filename) {
  const index = filename.lastIndexOf(".");
  return index >= 0 ? filename.slice(index).toLowerCase() : "";
}

function sanitizeAssetStem(value) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

function modelContentType(extension) {
  return extension === ".glb" ? "model/gltf-binary" : "model/gltf+json";
}
