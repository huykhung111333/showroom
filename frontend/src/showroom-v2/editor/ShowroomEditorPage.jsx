import { useEffect, useState } from "react";
import { AdminError } from "../../admin/AdminCommon";
import { loadAdminProducts } from "../../admin/adminApi";
import {
  createShowroomDraft,
  loadAdminShowroom,
  publishShowroom,
  publishShowroomDraft,
  saveShowroomSnapshot,
} from "../../admin/showroomAdminApi";
import { useShowroomV2EditorStore } from "../../stores/showroomV2EditorStore";
import { EditorCanvas } from "./EditorCanvas";
import { ProductPanel } from "./ProductPanel";
import { PropertyPanel } from "./PropertyPanel";

function localId() {
  return `local-${crypto.randomUUID()}`;
}

function serializePlacement(placement) {
  return {
    productId: placement.productId,
    instanceLabel: placement.instanceLabel || placement.product?.name || placement.productId,
    position: placement.position ?? [0, 0, 0],
    rotation: placement.rotation ?? [0, 0, 0],
    scale: placement.scale ?? [1, 1, 1],
    isInteractive: placement.isInteractive !== false,
    overrides: placement.overrides ?? null,
  };
}

function serializeSnapshot(showroom, placements) {
  return {
    name: showroom.name,
    description: showroom.description ?? null,
    spaceType: showroom.spaceType,
    roomTemplateId: showroom.roomTemplateId ?? null,
    roomConfig: showroom.roomConfig ?? null,
    thumbnailAssetId: showroom.thumbnailAssetId ?? null,
    products: placements.map(serializePlacement),
  };
}

function nextInstanceLabel(product, placements) {
  const sameProduct = placements.filter((placement) => placement.productId === product.id);
  if (sameProduct.length === 0) return product.name;
  const used = new Set(sameProduct.map((placement) => placement.instanceLabel));
  let suffix = 2;
  while (used.has(`${product.name} (${suffix})`)) suffix += 1;
  return `${product.name} (${suffix})`;
}

export function ShowroomEditorPage({ showroomId, adminApiKey, onNavigate }) {
  const [loadError, setLoadError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const state = useShowroomV2EditorStore();
  const initEditor = state.init;
  const selectedPlacement = state.placements.find(
    (placement) => placement.id === state.selectedPlacementId,
  ) ?? null;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const [products, initialShowroom] = await Promise.all([
          loadAdminProducts(adminApiKey, { signal: controller.signal }),
          loadAdminShowroom(showroomId, adminApiKey, { signal: controller.signal }),
        ]);
        let showroom = initialShowroom;
        if (["PUBLISHED", "UNLISTED"].includes(showroom.status) && !showroom.draft) {
          await createShowroomDraft(showroomId, adminApiKey);
          showroom = await loadAdminShowroom(showroomId, adminApiKey, {
            signal: controller.signal,
          });
        }
        initEditor(showroom, products);
        setLoadError(null);
      } catch (error) {
        if (error.name !== "AbortError") setLoadError(error);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [showroomId, adminApiKey, initEditor]);

  useEffect(() => {
    const handler = (event) => {
      if (state.isDirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [state.isDirty]);

  function handleAddProduct(product) {
    const duplicate = state.placements.some((placement) => placement.productId === product.id);
    if (duplicate && !window.confirm(`${product.name} is already in this showroom. Add another instance?`)) {
      return;
    }
    const placement = {
      id: localId(),
      productId: product.id,
      product,
      instanceLabel: nextInstanceLabel(product, state.placements),
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      isInteractive: true,
      overrides: null,
    };
    state.addPlacement(placement);
    state.requestFrame(placement.id);
  }

  function handleDuplicatePlacement(id = state.selectedPlacementId) {
    const source = state.placements.find((placement) => placement.id === id);
    if (!source || !window.confirm(`Duplicate "${source.instanceLabel}"?`)) return;
    const product = source.product ?? { id: source.productId, name: source.productId };
    const duplicate = {
      ...structuredClone(source),
      id: localId(),
      instanceLabel: nextInstanceLabel(product, state.placements),
      position: [
        (source.position?.[0] ?? 0) + 0.5,
        source.position?.[1] ?? 0,
        (source.position?.[2] ?? 0) + 0.5,
      ],
    };
    state.duplicatePlacement(duplicate);
    state.requestFrame(duplicate.id);
  }

  function handleDeletePlacement(id = state.selectedPlacementId) {
    const placement = state.placements.find((item) => item.id === id);
    if (!placement || !window.confirm(`Remove "${placement.instanceLabel}" from this showroom?`)) return;
    state.removePlacement(id);
  }

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await saveShowroomSnapshot(
        showroomId,
        serializeSnapshot(state.showroom, state.placements),
        adminApiKey,
      );
      state.markSaved(updated);
      return true;
    } catch (error) {
      setSaveError(error);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handlePublish() {
    if (state.isDirty && !window.confirm("Save the complete snapshot and publish it?")) return;
    if (state.isDirty && !(await handleSave())) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = state.hasDraft
        ? await publishShowroomDraft(showroomId, adminApiKey)
        : await publishShowroom(showroomId, adminApiKey);
      state.init(updated, state.productCatalog);
    } catch (error) {
      setSaveError(error);
    } finally {
      setSaving(false);
    }
  }

  function handleBack() {
    if (state.isDirty && !window.confirm("Discard unsaved changes?")) return;
    onNavigate("/admin/showrooms");
  }

  if (loading) {
    return <div className="v2-editor-loading"><p className="admin-muted">Loading showroom...</p></div>;
  }

  if (loadError) {
    return (
      <div className="v2-editor-loading">
        <AdminError error={loadError} />
        <button type="button" className="v2-toolbar-btn" onClick={handleBack}>Back to Showrooms</button>
      </div>
    );
  }

  return (
    <div className="v2-editor-shell">
      <div className="v2-body">
        <aside className="v2-sidebar" aria-label="Scene and product library">
          <ProductPanel
            products={state.productCatalog}
            placements={state.placements}
            selectedPlacementId={state.selectedPlacementId}
            hiddenPlacementIds={state.hiddenPlacementIds}
            onAddProduct={handleAddProduct}
            onSelect={(id) => {
              state.selectPlacement(id);
              state.requestFrame(id);
            }}
            onToggleVisibility={state.togglePlacementVisibility}
            onDuplicate={handleDuplicatePlacement}
            onDelete={handleDeletePlacement}
          />
        </aside>

        <main className="v2-viewport">
          {saveError && <div className="v2-save-error"><AdminError error={saveError} /></div>}
          {state.hasDraft && (
            <div className="v2-draft-banner">Editing draft - live version unchanged</div>
          )}
          <EditorCanvas
            showroom={state.showroom}
            placements={state.placements.filter(
              (placement) => !state.hiddenPlacementIds.includes(placement.id),
            )}
            selectedPlacementId={state.selectedPlacementId}
            gizmoMode={state.gizmoMode}
            transformSpace={state.transformSpace}
            snapEnabled={state.snapEnabled}
            snapSize={state.snapSize}
            frameRequest={state.frameRequest}
            isDirty={state.isDirty}
            saving={saving}
            canUndo={state.undoStack.length > 0}
            canRedo={state.redoStack.length > 0}
            isPreviewMode={state.isPreviewMode}
            onPlacementClick={state.selectPlacement}
            onClearSelection={state.clearSelection}
            onTransformChange={state.updatePlacementTransform}
            onGizmoMode={state.setGizmoMode}
            onTransformSpace={state.setTransformSpace}
            onToggleSnap={state.setSnapEnabled}
            onSnapSize={state.setSnapSize}
            onSave={handleSave}
            onPublish={handlePublish}
            onPreview={() => state.setPreviewMode(!state.isPreviewMode)}
            onBack={handleBack}
            onUndo={state.undo}
            onRedo={state.redo}
            onDuplicate={handleDuplicatePlacement}
            onDelete={handleDeletePlacement}
            onFrameSelected={() => state.requestFrame(state.selectedPlacementId)}
            onFrameAll={() => state.requestFrame("all")}
          />
          <div className="v2-statusbar">
            <span className={state.isDirty ? "v2-statusbar-item--warn" : "v2-statusbar-item--success"}>
              {saving ? "Saving..." : state.isDirty ? "Unsaved changes" : "Saved"}
            </span>
            <span className="v2-statusbar-sep" />
            <span>{state.placements.length} placements</span>
            {selectedPlacement && <><span className="v2-statusbar-sep" /><span>{selectedPlacement.instanceLabel}</span></>}
            <span style={{ flex: 1 }} />
            <span>{state.showroom.spaceType.replaceAll("_", " ")}</span>
            <span className="v2-statusbar-sep" />
            <span>T/R/S Tools | F Focus | Home All | Ctrl+Z Undo</span>
          </div>
        </main>

        <aside className="v2-inspector" aria-label="Inspector">
          <PropertyPanel
            showroom={state.showroom}
            placement={selectedPlacement}
            onUpdateShowroom={state.updateShowroomField}
            onUpdatePlacement={state.updatePlacement}
            onUpdateTransform={state.updatePlacementTransform}
            onDuplicate={handleDuplicatePlacement}
            onDelete={handleDeletePlacement}
          />
        </aside>
      </div>
    </div>
  );
}
