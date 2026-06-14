import { useEffect, useRef, useState } from "react";
import { AdminError } from "../../admin/AdminCommon";
import {
  loadAdminShowroom,
  updateShowroom,
  addShowroomProduct,
  updateShowroomProduct,
  removeShowroomProduct,
  publishShowroom,
} from "../../admin/showroomAdminApi";
import { useShowroomV2EditorStore } from "../../stores/showroomV2EditorStore";
import { EditorCanvas } from "./EditorCanvas";
import { ProductPanel } from "./ProductPanel";
import { PropertyPanel } from "./PropertyPanel";

// Temporary IDs for placements not yet persisted (prefixed so we can detect them)
const TEMP_PREFIX = "tmp-";
function isTempId(id) { return typeof id === "string" && id.startsWith(TEMP_PREFIX); }
function tempId() { return `${TEMP_PREFIX}${Math.random().toString(36).slice(2)}`; }

function serializePlacementForApi(placement) {
  const pos = placement.position ?? [placement.positionX ?? 0, placement.positionY ?? 0, placement.positionZ ?? 0];
  const rot = placement.rotation ?? [placement.rotationX ?? 0, placement.rotationY ?? 0, placement.rotationZ ?? 0];
  const scl = placement.scale ?? [placement.scaleX ?? 1, placement.scaleY ?? 1, placement.scaleZ ?? 1];
  return {
    productId: placement.productId,
    position: Array.isArray(pos) ? pos : [pos.x ?? 0, pos.y ?? 0, pos.z ?? 0],
    rotation: Array.isArray(rot) ? rot : [rot.x ?? 0, rot.y ?? 0, rot.z ?? 0],
    scale: Array.isArray(scl) ? scl : [scl.x ?? 1, scl.y ?? 1, scl.z ?? 1],
    isInteractive: placement.isInteractive !== false,
    instanceLabel: placement.instanceLabel ?? null,
    overrides: placement.overrides ?? null,
  };
}

export function ShowroomEditorPage({ showroomId, adminApiKey, onNavigate }) {
  const [loadError, setLoadError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const init = useShowroomV2EditorStore((s) => s.init);
  const showroom = useShowroomV2EditorStore((s) => s.showroom);
  const placements = useShowroomV2EditorStore((s) => s.placements);
  const selectedPlacementId = useShowroomV2EditorStore((s) => s.selectedPlacementId);
  const gizmoMode = useShowroomV2EditorStore((s) => s.gizmoMode);
  const snapEnabled = useShowroomV2EditorStore((s) => s.snapEnabled);
  const snapSize = useShowroomV2EditorStore((s) => s.snapSize);
  const isDirty = useShowroomV2EditorStore((s) => s.isDirty);

  const selectPlacement = useShowroomV2EditorStore((s) => s.selectPlacement);
  const clearSelection = useShowroomV2EditorStore((s) => s.clearSelection);
  const addPlacement = useShowroomV2EditorStore((s) => s.addPlacement);
  const updatePlacementTransform = useShowroomV2EditorStore((s) => s.updatePlacementTransform);
  const updatePlacementInteractive = useShowroomV2EditorStore((s) => s.updatePlacementInteractive);
  const removePlacement = useShowroomV2EditorStore((s) => s.removePlacement);
  const setGizmoMode = useShowroomV2EditorStore((s) => s.setGizmoMode);
  const setSnapEnabled = useShowroomV2EditorStore((s) => s.setSnapEnabled);
  const setSnapSize = useShowroomV2EditorStore((s) => s.setSnapSize);
  const markSaved = useShowroomV2EditorStore((s) => s.markSaved);
  const isPreviewMode = useShowroomV2EditorStore((s) => s.isPreviewMode);
  const setPreviewMode = useShowroomV2EditorStore((s) => s.setPreviewMode);

  // Track placements whose transforms need to be flushed to the API.
  const dirtyTransformsRef = useRef(new Set());

  // ─── Load ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    const controller = new AbortController();
    loadAdminShowroom(showroomId, adminApiKey, { signal: controller.signal })
      .then((data) => { init(data); setLoading(false); setLoadError(null); })
      .catch((err) => { if (err.name !== "AbortError") { setLoadError(err); setLoading(false); } });
    // Reset to loading state on cleanup so the UI shows a spinner if showroomId changes.
    return () => { controller.abort(); setLoading(true); setLoadError(null); };
  }, [showroomId, adminApiKey, init]);

  // ─── Guard unsaved changes on browser back ────────────────────────────────

  useEffect(() => {
    const handler = (e) => {
      if (isDirty) { e.preventDefault(); e.returnValue = ""; }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // ─── Add product to scene ─────────────────────────────────────────────────

  async function handleAddProduct(product) {
    const localId = tempId();
    const newPlacement = {
      id: localId,
      productId: product.id,
      product: { id: product.id, name: product.name, modelUrl: product.modelUrl, resolvedModelUrl: product.modelUrl },
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      isInteractive: true,
      instanceLabel: null,
      overrides: null,
    };
    addPlacement(newPlacement);

    try {
      const created = await addShowroomProduct(
        showroomId,
        serializePlacementForApi(newPlacement),
        adminApiKey,
      );
      // Replace temp ID with real one from server
      useShowroomV2EditorStore.getState().removePlacement(localId);
      useShowroomV2EditorStore.getState().addPlacement({
        ...newPlacement,
        ...created,
        product: created.product ?? newPlacement.product,
        id: created.id,
      });
      useShowroomV2EditorStore.getState().selectPlacement(created.id);
    } catch (err) {
      // Roll back
      useShowroomV2EditorStore.getState().removePlacement(localId);
      setSaveError(err);
    }
  }

  // ─── Transform change (from TransformControls drag-end or inputs) ─────────

  function handleTransformChange(id, transform) {
    updatePlacementTransform(id, transform);
    if (!isTempId(id)) {
      dirtyTransformsRef.current.add(id);
    }
  }

  // ─── Delete placement ─────────────────────────────────────────────────────

  async function handleDeletePlacement(id) {
    removePlacement(id);
    if (!isTempId(id)) {
      try {
        await removeShowroomProduct(showroomId, id, adminApiKey);
      } catch (err) {
        setSaveError(err);
      }
    }
  }

  // ─── Save (metadata + dirty transforms) ──────────────────────────────────

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      // Save showroom metadata
      await updateShowroom(showroomId, {
        name: showroom.name,
        description: showroom.description,
        roomConfig: showroom.roomConfig,
      }, adminApiKey);

      // Flush dirty transforms
      const dirty = [...dirtyTransformsRef.current];
      await Promise.all(
        dirty.map((pid) => {
          const p = useShowroomV2EditorStore.getState().placements.find((x) => x.id === pid);
          if (!p) return Promise.resolve();
          return updateShowroomProduct(showroomId, pid, serializePlacementForApi(p), adminApiKey);
        }),
      );
      dirtyTransformsRef.current.clear();
      markSaved();
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  // ─── Publish ──────────────────────────────────────────────────────────────

  async function handlePublish() {
    if (isDirty && !window.confirm("You have unsaved changes. Save and publish?")) return;
    if (isDirty) await handleSave();
    setSaving(true);
    try {
      await publishShowroom(showroomId, adminApiKey);
      const updated = await loadAdminShowroom(showroomId, adminApiKey);
      init(updated);
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  // ─── Back navigation ──────────────────────────────────────────────────────

  function handleBack() {
    if (isDirty && !window.confirm("Discard unsaved changes?")) return;
    onNavigate("/admin/showrooms");
  }

  // ─── Update label / interactive ──────────────────────────────────────────

  function handleUpdateLabel(id, instanceLabel) {
    useShowroomV2EditorStore.setState((state) => ({
      placements: state.placements.map((p) => (p.id === id ? { ...p, instanceLabel } : p)),
      isDirty: true,
    }));
    if (!isTempId(id)) dirtyTransformsRef.current.add(id);
  }

  async function handleUpdateInteractive(id, isInteractive) {
    updatePlacementInteractive(id, isInteractive);
    if (!isTempId(id)) dirtyTransformsRef.current.add(id);
  }

  const selectedPlacement = placements.find((p) => p.id === selectedPlacementId) ?? null;

  // Preview link — only available when draft exists
  const previewToken = showroom?.draft?.previewToken;
  const previewLink = previewToken
    ? `${window.location.origin}/showrooms/${encodeURIComponent(showroomId)}?preview=${encodeURIComponent(previewToken)}`
    : null;

  function handleTogglePreview() {
    setPreviewMode(!isPreviewMode);
  }

  // ─── Render ───────────────────────────────────────────────────────────────

  const selectedPlacementCoords = selectedPlacement
    ? (() => {
        const p = selectedPlacement.position;
        const x = p?.[0] ?? 0;
        const y = p?.[1] ?? 0;
        const z = p?.[2] ?? 0;
        return `X ${x.toFixed(2)}  Y ${y.toFixed(2)}  Z ${z.toFixed(2)}`;
      })()
    : null;

  if (loading) {
    return (
      <div className="v2-editor-loading">
        <p className="admin-muted">Loading showroom…</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="v2-editor-loading">
        <AdminError error={loadError} />
        <button type="button" className="v2-toolbar-btn" onClick={() => onNavigate("/admin/showrooms")}>Back to Showrooms</button>
      </div>
    );
  }

  return (
    <div className="v2-editor-shell">
      <div className="v2-body">
        {/* Left sidebar */}
        <aside className="v2-sidebar">
          <PropertyPanel
            placement={selectedPlacement}
            onUpdateTransform={handleTransformChange}
            onUpdateLabel={handleUpdateLabel}
            onUpdateInteractive={handleUpdateInteractive}
            onDelete={handleDeletePlacement}
          />
          <ProductPanel adminApiKey={adminApiKey} onAddProduct={handleAddProduct} />
        </aside>

        {/* Viewport: toolbar + canvas + status bar */}
        <div className="v2-viewport">
          {saveError && (
            <div className="v2-save-error">
              <AdminError error={saveError} />
            </div>
          )}
          <EditorCanvas
            showroom={showroom}
            placements={placements}
            selectedPlacementId={selectedPlacementId}
            gizmoMode={gizmoMode}
            snapEnabled={snapEnabled}
            snapSize={snapSize}
            isDirty={isDirty}
            saving={saving}
            previewLink={previewLink}
            isPreviewMode={isPreviewMode}
            onPlacementClick={(id) => selectedPlacementId === id ? clearSelection() : selectPlacement(id)}
            onTransformChange={handleTransformChange}
            onGizmoMode={setGizmoMode}
            onToggleSnap={setSnapEnabled}
            onSnapSize={setSnapSize}
            onSave={handleSave}
            onPublish={handlePublish}
            onPreview={handleTogglePreview}
            onBack={handleBack}
          />

          {/* Status bar */}
          <div className="v2-statusbar">
            <span className="v2-statusbar-item">
              {isDirty
                ? <span className="v2-statusbar-item--warn">● Unsaved changes</span>
                : <span className="v2-statusbar-item--success">✓ Saved</span>}
            </span>
            <span className="v2-statusbar-sep" />
            <span className="v2-statusbar-item">
              {placements.length} placement{placements.length !== 1 ? "s" : ""}
            </span>
            {selectedPlacement && (
              <>
                <span className="v2-statusbar-sep" />
                <span className="v2-statusbar-item v2-statusbar-item--highlight">
                  {selectedPlacement.product?.name ?? "Selected"}
                </span>
                <span className="v2-statusbar-item">{selectedPlacementCoords}</span>
              </>
            )}
            <span style={{ flex: 1 }} />
            {showroom?.spaceType && (
              <span className="v2-statusbar-item v2-statusbar-item--muted">
                {showroom.spaceType.replace(/_/g, " ")}
              </span>
            )}
            <span className="v2-statusbar-sep" />
            <span className="v2-statusbar-item">T Move · R Rotate · S Scale</span>
          </div>
        </div>
      </div>
    </div>
  );
}
