import { useEffect, useRef, useState, useCallback } from "react";
import { AdminError, ConfirmDialog, useToast } from "../../admin/AdminCommon";
import { loadAdminProducts, loadAdminEnvironments, createUpload, completeUpload, uploadAssetFile, loadUploadCapabilities } from "../../admin/adminApi";
import {
  createShowroomDraft,
  discardShowroomDraft,
  loadAdminShowroom,
  publishShowroom,
  publishShowroomDraft,
  saveShowroomSnapshot,
  validateShowroomPublish,
} from "../../admin/showroomAdminApi";
import { useShowroomV2EditorStore } from "../../stores/showroomV2EditorStore";
import { getRoomDimensions } from "../roomGeometry";
import { captureThumbnailAtSpawn } from "./thumbnailCapture";
import { EditorCanvas } from "./EditorCanvas";
import { ProductPanel } from "./ProductPanel";
import { PropertyPanel } from "./PropertyPanel";
import { thumbnailUploadUnavailableMessage } from "./thumbnailCapability.js";
import { validateGlbFile } from "./localProductValidation.js";
import { openLocalProductRepository, createLocalProductRecord } from "./localProductRepository.js";
import { promoteAllWithApiKey } from "./promoteLocalProduct.js";

const PLAYER_EYE_HEIGHT = 1.7;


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

function defaultSpawnFor(spaceType, roomConfig) {
  if (spaceType === "INFINITE_STUDIO") {
    return { position: [0, PLAYER_EYE_HEIGHT, 8], direction: [0, 0, -1] };
  }
  const dims = getRoomDimensions(roomConfig);
  return {
    position: [0, PLAYER_EYE_HEIGHT, dims.depth / 2 - 2],
    direction: [0, 0, -1],
  };
}

// ─── Publish Validation Dialog ────────────────────────────────────────────────

function PublishValidationDialog({ issues, onClose }) {
  return (
    <div
      className="v2-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Publish validation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="v2-modal-content" style={{ maxWidth: 480, padding: "1.5rem" }}>
        <h2 style={{ margin: "0 0 0.75rem" }}>Cannot Publish</h2>
        <p style={{ margin: "0 0 1rem", color: "var(--v2-muted)" }}>
          Fix the following issues before publishing:
        </p>
        <ul style={{ margin: "0 0 1.25rem", paddingLeft: "1.25rem" }}>
          {issues.map((issue, i) => (
            <li key={i} style={{ marginBottom: "0.4rem" }}>
              <strong>{issue.productName ?? issue.code}</strong>
              {issue.productName ? " — " : ": "}
              {issue.message}
            </li>
          ))}
        </ul>
        <button type="button" className="v2-toolbar-btn" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

export function ShowroomEditorPage({ showroomId, adminApiKey, onNavigate }) {
  const [loadError, setLoadError] = useState(null);
  const [loading, setLoading] = useState(true);
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [publishValidation, setPublishValidation] = useState(null);
  const [environments, setEnvironments] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const [localProducts, setLocalProducts] = useState([]);
  const repoRef = useRef(null);
  // promotionState: null | { phase: "promoting"|"done", total, succeeded, failed: [{localId, error, assetId}] }
  const [promotionState, setPromotionState] = useState(null);

  function showConfirm(options) {
    return new Promise((resolve) => {
      setConfirmState({ ...options, resolve });
    });
  }
  function handleConfirmAccept() {
    const { resolve } = confirmState;
    setConfirmState(null);
    resolve(true);
  }
  function handleConfirmCancel() {
    const { resolve } = confirmState;
    setConfirmState(null);
    resolve(false);
  }

  // Ref shared with EditorCanvas to read the current Three.js camera/gl for "Set from camera" and thumbnail capture
  const cameraStateRef = useRef(null);
  // Hidden file input for manual thumbnail upload
  const thumbnailUploadRef = useRef(null);

  const state = useShowroomV2EditorStore();
  const initEditor = state.init;
  const selectedPlacement = state.placements.find(
    (placement) => placement.id === state.selectedPlacementId,
  ) ?? null;

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const [products, initialShowroom, envs] = await Promise.all([
          loadAdminProducts(adminApiKey, { signal: controller.signal }),
          loadAdminShowroom(showroomId, adminApiKey, { signal: controller.signal }),
          loadAdminEnvironments(adminApiKey, { signal: controller.signal }).catch(() => []),
        ]);
        let showroom = initialShowroom;
        if (["PUBLISHED", "UNLISTED"].includes(showroom.status) && !showroom.draft) {
          await createShowroomDraft(showroomId, adminApiKey);
          showroom = await loadAdminShowroom(showroomId, adminApiKey, {
            signal: controller.signal,
          });
        }
        initEditor(showroom, products);
        setEnvironments(envs ?? []);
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

  // Open IndexedDB repo once on mount; recover persisted local products; revoke URLs on unmount
  useEffect(() => {
    let cancelled = false;
    openLocalProductRepository().then((repo) => {
      if (cancelled) { repo.revokeAll(); return; }
      repoRef.current = repo;
      repo.loadAll().then((records) => {
        if (cancelled) return;
        if (records.length > 0) {
          setLocalProducts(records);
          toast?.(`${records.length} imported file${records.length === 1 ? "" : "s"} restored from previous session.`);
        }
      });
    }).catch(() => {
      // IndexedDB unavailable (private browsing, etc.) — silently degrade
    });
    return () => {
      cancelled = true;
      repoRef.current?.revokeAll();
      repoRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleDropGlb = useCallback(async (file) => {
    const capabilities = await loadUploadCapabilities(adminApiKey).catch(() => null);
    const maxBytes = capabilities?.maxBytesByKind?.MODEL ?? null;
    const error = await validateGlbFile(file, maxBytes);
    if (error) throw new Error(error);

    const repo = repoRef.current;
    if (!repo) throw new Error("Local storage is not available. Try reloading the page.");

    const id = `local-${crypto.randomUUID()}`;
    const record = createLocalProductRecord(id, file, file.name);
    const saved = await repo.save(record);
    setLocalProducts((prev) => [...prev, saved]);
    toast?.(`"${file.name}" imported.`);
  }, [adminApiKey, toast]);

  function handlePlaceLocalProduct(lp) {
    const placement = {
      id: localId(),
      productId: lp.id,
      product: {
        id: lp.id,
        name: lp.name,
        status: "LOCAL",
        resolvedModelUrl: lp.objectUrl,
        modelAsset: { status: "LOCAL" },
      },
      instanceLabel: lp.name.replace(/\.glb$/i, ""),
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      isInteractive: true,
      overrides: null,
    };
    state.addPlacement(placement);
    state.requestFrame(placement.id);
  }

  async function handleRemoveLocalProduct(id) {
    const repo = repoRef.current;
    if (repo) await repo.delete(id);
    setLocalProducts((prev) => prev.filter((lp) => lp.id !== id));
    // Remove any placements that reference this local product
    const dangling = state.placements.filter((p) => p.productId === id);
    dangling.forEach((p) => state.removePlacement(p.id));
  }

  async function handleAddProduct(product) {
    const duplicate = state.placements.some((placement) => placement.productId === product.id);
    if (duplicate && !await showConfirm({ title: `Add another "${product.name}"?`, description: "This product is already in the showroom.", confirmLabel: "Add anyway" })) {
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

  async function handleDuplicatePlacement(id = state.selectedPlacementId) {
    const source = state.placements.find((placement) => placement.id === id);
    if (!source) return;
    if (!await showConfirm({ title: `Duplicate "${source.instanceLabel}"?`, confirmLabel: "Duplicate" })) return;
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

  async function handleDeletePlacement(id = state.selectedPlacementId) {
    const placement = state.placements.find((item) => item.id === id);
    if (!placement) return;
    if (!await showConfirm({ title: `Remove "${placement.instanceLabel}"?`, description: "This cannot be undone after saving.", confirmLabel: "Remove", confirmVariant: "danger" })) return;
    state.removePlacement(id);
  }

  function handleSelectSpawn() {
    state.selectSpawn();
    state.requestFrame("spawn");
  }

  function handleUpdateSpawnPoint(spawnPoint) {
    state.updateSpawnPoint(spawnPoint);
  }

  function handleResetSpawn() {
    const spawn = defaultSpawnFor(state.showroom.spaceType, state.showroom.roomConfig);
    state.updateSpawnPoint(spawn, "Reset spawn point");
  }

  function handleSetSpawnFromCamera() {
    const cam = cameraStateRef.current?.camera;
    if (!cam) return;
    const position = cam.position.toArray();
    const lookVec = [
      -cam.matrixWorld.elements[8],
      -cam.matrixWorld.elements[9],
      -cam.matrixWorld.elements[10],
    ];
    const len = Math.sqrt(lookVec[0] ** 2 + lookVec[1] ** 2 + lookVec[2] ** 2);
    const direction = len > 0 ? lookVec.map((v) => v / len) : [0, 0, -1];
    state.updateSpawnPoint({ position, direction }, "Set spawn from camera");
  }

  async function runPromotion(retryItems) {
    const items = retryItems ?? state.placements
      .filter((p) => p.productId?.startsWith("local-"))
      .map((p) => {
        const lp = localProducts.find((l) => l.id === p.productId);
        return lp ? { localProduct: lp } : null;
      })
      .filter(Boolean);

    if (items.length === 0) return { succeeded: [], failed: [] };

    setPromotionState({ phase: "promoting", total: items.length, succeeded: 0, failed: [] });

    const results = await promoteAllWithApiKey(items, adminApiKey);

    const succeeded = results.filter((r) => !r.error);
    const failed = results.filter((r) => r.error);
    setPromotionState({ phase: "done", total: items.length, succeeded: succeeded.length, failed });

    // Apply successful promotions: replace local-* IDs in the store placements
    if (succeeded.length > 0) {
      for (const s of succeeded) {
        const { productId, productName } = s.result;
        const lp = localProducts.find((l) => l.id === s.localId);
        // Update all placements referencing this local product
        state.placements
          .filter((p) => p.productId === s.localId)
          .forEach((p) => {
            state.updatePlacement(p.id, {
              productId,
              product: {
                id: productId,
                name: productName,
                status: "DRAFT",
                modelAsset: { status: "READY" },
              },
            }, "Promote local product");
          });
        // Remove from localProducts list
        if (lp) {
          setLocalProducts((prev) => prev.filter((l) => l.id !== s.localId));
          await repoRef.current?.delete(s.localId);
        }
      }
    }

    return { succeeded: succeeded.map((s) => s.localId), failed };
  }

  async function handleSave() {
    const localPlacements = state.placements.filter((p) => p.productId?.startsWith("local-"));

    if (localPlacements.length > 0) {
      // Promote before saving
      const { failed } = await runPromotion();
      if (failed.length > 0) {
        // Partial failure — user sees retry UI, don't proceed with save
        return false;
      }
      setPromotionState(null);
    }

    setSaving(true);
    setSaveError(null);
    try {
      const updated = await saveShowroomSnapshot(
        showroomId,
        serializeSnapshot(state.showroom, state.placements),
        adminApiKey,
      );
      state.markSaved(updated);
      toast?.("Saved successfully.");
      return true;
    } catch (error) {
      setSaveError(error);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleRetryPromotion() {
    if (!promotionState?.failed?.length) return;
    // Rebuild retry items using saved assetId for resumable uploads
    const retryItems = promotionState.failed.map((f) => {
      const lp = localProducts.find((l) => l.id === f.localId);
      if (!lp) return null;
      return { localProduct: lp, previousAssetId: f.assetId };
    }).filter(Boolean);

    const { failed } = await runPromotion(retryItems);
    if (failed.length === 0) {
      setPromotionState(null);
      // All retried — proceed with save
      await handleSave();
    }
  }

  async function handlePublish() {
    // Save unsaved changes first
    if (state.isDirty) {
      if (!await showConfirm({ title: "Save and publish?", description: "Unsaved changes will be saved and the showroom will be published.", confirmLabel: "Save & Publish", confirmVariant: "danger" })) return;
      if (!(await handleSave())) return;
    }

    // Validate before publish
    setSaving(true);
    setSaveError(null);
    try {
      const validation = await validateShowroomPublish(showroomId, adminApiKey);
      if (!validation.valid) {
        setPublishValidation(validation);
        return;
      }
    } catch (error) {
      setSaveError(error);
      return;
    } finally {
      setSaving(false);
    }

    // Proceed with publish
    setSaving(true);
    try {
      const updated = state.hasDraft
        ? await publishShowroomDraft(showroomId, adminApiKey)
        : await publishShowroom(showroomId, adminApiKey);
      state.init(updated, state.productCatalog);
      toast?.("Published successfully.");
    } catch (error) {
      // If backend re-validates and returns issues, show them
      if (error.status === 422 && error.details?.issues) {
        setPublishValidation({ valid: false, issues: error.details.issues });
      } else {
        setSaveError(error);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDiscardDraft() {
    if (!await showConfirm({ title: "Discard working copy?", description: "This will revert all unsaved changes to the live version.", confirmLabel: "Discard", confirmVariant: "danger" })) return;
    setSaving(true);
    setSaveError(null);
    try {
      await discardShowroomDraft(showroomId, adminApiKey);
      // Reload showroom from live data
      const refreshed = await loadAdminShowroom(showroomId, adminApiKey);
      state.init(refreshed, state.productCatalog);
    } catch (error) {
      setSaveError(error);
    } finally {
      setSaving(false);
    }
  }

  async function handleCaptureThumbnail() {
    const captureState = cameraStateRef.current;
    if (!captureState?.gl || !captureState.camera || !captureState.scene) {
      setSaveError(new Error("Canvas not ready for capture. Try again after the scene loads."));
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const spawnPoint =
        state.showroom.roomConfig?.spawnPoint ??
        defaultSpawnFor(state.showroom.spaceType, state.showroom.roomConfig);
      const blob = await captureThumbnailAtSpawn({ ...captureState, spawnPoint });
      await uploadThumbnail(blob, "image/png", "thumbnail.png");
    } catch (error) {
      setSaveError(error);
    } finally {
      setSaving(false);
    }
  }

  async function handleUploadThumbnail(file) {
    setSaving(true);
    setSaveError(null);
    try {
      await uploadThumbnail(file, file.type || "image/png", file.name);
    } catch (error) {
      setSaveError(error);
    } finally {
      setSaving(false);
    }
  }

  async function uploadThumbnail(blob, contentType, filename) {
    const capabilities = await loadUploadCapabilities(adminApiKey);
    if (!capabilities.directUpload) {
      throw new Error(thumbnailUploadUnavailableMessage(capabilities));
    }

    const key = `showrooms/${showroomId}/thumbnails/${Date.now()}-${crypto.randomUUID()}.png`;
    const { asset, upload } = await createUpload(
      {
        key,
        kind: "IMAGE",
        filename,
        declaredSizeBytes: blob.size,
        declaredContentType: contentType,
      },
      adminApiKey,
    );

    await uploadAssetFile(upload, blob);
    const completedAsset = await completeUpload(asset.id, adminApiKey);

    if (completedAsset.status !== "READY") {
      throw new Error(`Thumbnail asset validation failed (status: ${completedAsset.status})`);
    }

    // Save snapshot with the new thumbnailAssetId
    const snapshot = serializeSnapshot(
      { ...state.showroom, thumbnailAssetId: completedAsset.id },
      state.placements,
    );
    const updated = await saveShowroomSnapshot(showroomId, snapshot, adminApiKey);
    state.markSaved(updated);
  }

  async function handleChooseExistingThumbnail(assetId) {
    setSaving(true);
    setSaveError(null);
    try {
      const snapshot = serializeSnapshot(
        { ...state.showroom, thumbnailAssetId: assetId },
        state.placements,
      );
      const updated = await saveShowroomSnapshot(showroomId, snapshot, adminApiKey);
      state.markSaved(updated);
    } catch (error) {
      setSaveError(error);
    } finally {
      setSaving(false);
    }
  }

  async function handleBack() {
    if (state.isDirty && !await showConfirm({ title: "Leave without saving?", description: "Unsaved changes will be lost.", confirmLabel: "Leave", confirmVariant: "danger" })) return;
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
      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          description={confirmState.description}
          confirmLabel={confirmState.confirmLabel ?? "Confirm"}
          confirmVariant={confirmState.confirmVariant ?? "default"}
          onConfirm={handleConfirmAccept}
          onCancel={handleConfirmCancel}
        />
      )}
      {publishValidation && !publishValidation.valid && (
        <PublishValidationDialog
          issues={publishValidation.issues}
          onClose={() => setPublishValidation(null)}
        />
      )}

      <div className="v2-body">
        <aside className="v2-sidebar" aria-label="Scene and product library">
          <ProductPanel
            products={state.productCatalog}
            placements={state.placements}
            localProducts={localProducts}
            selectedPlacementId={state.selectedPlacementId}
            selectedSpawn={state.selectedSpawn}
            selectedRoom={state.selection?.type === "room"}
            hiddenPlacementIds={state.hiddenPlacementIds}
            lockedPlacementIds={state.lockedPlacementIds}
            placementSort={state.placementSort}
            onAddProduct={handleAddProduct}
            onSelect={(id) => {
              state.selectPlacement(id);
              state.requestFrame(id);
            }}
            onSelectSpawn={handleSelectSpawn}
            onSelectRoom={state.selectRoom}
            onToggleVisibility={state.togglePlacementVisibility}
            onLock={state.lockPlacement}
            onUnlock={state.unlockPlacement}
            onDuplicate={handleDuplicatePlacement}
            onDelete={handleDeletePlacement}
            onRemoveAll={state.removeAllPlacements}
            onSetPlacementSort={state.setPlacementSort}
            onDropGlb={handleDropGlb}
            onPlaceLocalProduct={handlePlaceLocalProduct}
            onRemoveLocalProduct={handleRemoveLocalProduct}
          />
        </aside>

        <main className="v2-viewport">
          {saveError && (
            <div className="v2-save-error" role="alert">
              <AdminError error={saveError} />
              <button
                type="button"
                className="v2-save-error-dismiss"
                aria-label="Dismiss error"
                onClick={() => setSaveError(null)}
              >
                ×
              </button>
            </div>
          )}
          {promotionState && (
            <div className="v2-promotion-banner" role="status">
              {promotionState.phase === "promoting" ? (
                <span>Uploading {promotionState.total} imported file{promotionState.total === 1 ? "" : "s"}…</span>
              ) : (
                <>
                  <span>
                    {promotionState.succeeded}/{promotionState.total} uploaded.
                    {promotionState.failed.length > 0 && ` ${promotionState.failed.length} failed.`}
                  </span>
                  {promotionState.failed.length > 0 && (
                    <button
                      type="button"
                      className="v2-toolbar-btn"
                      onClick={handleRetryPromotion}
                      disabled={saving}
                    >
                      Retry failed
                    </button>
                  )}
                  <button
                    type="button"
                    className="v2-save-error-dismiss"
                    aria-label="Dismiss promotion status"
                    onClick={() => setPromotionState(null)}
                  >×</button>
                </>
              )}
            </div>
          )}
          {state.hasDraft && (
            <div className="v2-draft-banner">
              <span>Editing working copy — live version unchanged</span>
              <div className="v2-draft-actions">
                <button type="button" className="v2-toolbar-btn" onClick={handleDiscardDraft} disabled={saving}>
                  Discard
                </button>
              </div>
            </div>
          )}
          <EditorCanvas
            showroom={state.showroom}
            placements={state.placements.filter(
              (placement) => !state.hiddenPlacementIds.includes(placement.id),
            )}
            selectedPlacementId={state.selectedPlacementId}
            lockedPlacementIds={state.lockedPlacementIds}
            isSpawnSelected={state.selectedSpawn}
            gizmoMode={state.gizmoMode}
            transformSpace={state.transformSpace}
            snapEnabled={state.snapEnabled}
            snapSize={state.snapSize}
            frameRequest={state.frameRequest}
            snapToFloorRequest={state.snapToFloorRequest}
            isDirty={state.isDirty}
            hasDraft={state.hasDraft}
            saving={saving}
            canUndo={state.undoStack.length > 0}
            canRedo={state.redoStack.length > 0}
            isPreviewMode={state.isPreviewMode}
            cameraStateRef={cameraStateRef}
            onPlacementClick={state.selectPlacement}
            onSpawnClick={handleSelectSpawn}
            onClearSelection={state.clearSelection}
            onTransformChange={state.updatePlacementTransform}
            onSpawnTransformChange={handleUpdateSpawnPoint}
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
            onFrameSelected={() => state.requestFrame(state.selectedSpawn ? "spawn" : state.selectedPlacementId)}
            onFrameAll={() => state.requestFrame("all")}
          />
          <div className="v2-statusbar">
            <span className={state.isDirty ? "v2-statusbar-item--warn" : "v2-statusbar-item--success"}>
              {saving ? "Saving..." : state.isDirty ? "Unsaved changes" : "Saved"}
            </span>
            <span className="v2-statusbar-sep" />
            <span>{state.placements.length} placements</span>
            {selectedPlacement && <><span className="v2-statusbar-sep" /><span>{selectedPlacement.instanceLabel}</span></>}
            {state.selectedSpawn && <><span className="v2-statusbar-sep" /><span>Spawn Point</span></>}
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
            selectedSpawn={state.selectedSpawn}
            environments={environments}
            placementBaseline={state.placementBaselines.get(state.selectedPlacementId) ?? null}
            skipResetConfirmation={state.skipResetConfirmation}
            onUpdateShowroom={state.updateShowroomField}
            onUpdatePlacement={state.updatePlacement}
            onUpdateTransform={state.updatePlacementTransform}
            onUpdateRoomConfig={state.updateRoomConfig}
            onUpdateSpawnPoint={handleUpdateSpawnPoint}
            onSelectSpawnInScene={handleSelectSpawn}
            onSetFromCamera={handleSetSpawnFromCamera}
            onResetSpawn={handleResetSpawn}
            onResetToBaseline={state.resetPlacementToBaseline}
            onSetSkipResetConfirmation={state.setSkipResetConfirmation}
            onSnapToFloor={state.requestSnapToFloor}
            onDuplicate={handleDuplicatePlacement}
            onDelete={handleDeletePlacement}
            onCaptureThumbnail={handleCaptureThumbnail}
            onUploadThumbnail={handleUploadThumbnail}
            onChooseExistingThumbnail={handleChooseExistingThumbnail}
            thumbnailUploadRef={thumbnailUploadRef}
            adminApiKey={adminApiKey}
          />
        </aside>
      </div>
    </div>
  );
}
