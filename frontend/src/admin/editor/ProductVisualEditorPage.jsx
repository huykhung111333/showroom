import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import "./productEditor.css";
import { AdminError, Modal } from "../AdminCommon";
import { getProductEditorData } from "../adminApi";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorLayout } from "./EditorLayout";
import { EditorHeader } from "./EditorHeader";
import { EditorModeTabs } from "./EditorModeTabs";
import { AssetPanel } from "./AssetPanel";
import { GalleryPanel } from "./GalleryPanel";
import { RightPanel } from "./RightPanel";
import { SettingsPanel } from "./SettingsPanel";
import { HotspotPanel } from "./HotspotPanel";
import { VariantsPanel } from "./VariantsPanel";
import { IntroPanel } from "./IntroPanel";
import { CanvasToolbar } from "./CanvasToolbar";
import { EditorUndoToast } from "./EditorUndoToast";
import { ProductViewerExperience } from "../../viewer/ProductViewerExperience";
import { resolveProductEditorCommandShortcut } from "./productEditorCommands";

const ProductEditorCanvas = lazy(() =>
  import("./ProductEditorCanvas").then((m) => ({ default: m.ProductEditorCanvas }))
);

// ── Canvas error boundary ─────────────────────────────────────────────────────

class CanvasErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="pe-canvas-error">
          <p className="pe-error">{this.props.t("canvasCrashed", { message: this.state.error.message })}</p>
          <button type="button" onClick={() => this.setState({ error: null })}>{this.props.t("retry")}</button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Loading skeleton ──────────────────────────────────────────────────────────

function EditorSkeleton() {
  return (
    <div className="pe-skeleton-shell">
      <div className="pe-skeleton-header pe-shimmer" />
      <div className="pe-skeleton-body">
        <div className="pe-skeleton-left pe-shimmer" />
        <div className="pe-skeleton-center pe-shimmer" />
        <div className="pe-skeleton-right pe-shimmer" />
      </div>
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export function ProductVisualEditorPage({
  productId,
  adminApiKey,
  onDocumentTitleChange,
  onNavigate,
  search = "",
  me,
}) {
  const { t } = useTranslation("editor");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [navigationSaveError, setNavigationSaveError] = useState(null);
  const [conflictBusy, setConflictBusy] = useState(false);
  const init = useProductEditorStore((s) => s.init);
  const isDirty = useProductEditorStore((s) => s.isDirty);
  const autosaveStatus = useProductEditorStore((s) => s.autosaveStatus);
  const reloadLatestDraft = useProductEditorStore((s) => s.reloadLatestDraft);
  const keepChangesAfterConflict = useProductEditorStore((s) => s.keepChangesAfterConflict);
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const storeProductId = useProductEditorStore((s) => s.productId);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);
  const exitPreview = useProductEditorStore((s) => s.exitPreview);
  const triggerSave  = useProductEditorStore((s) => s._triggerImmediateSave);
  const undoDraft = useProductEditorStore((s) => s.undoDraft);
  const redoDraft = useProductEditorStore((s) => s.redoDraft);
  const hotspotPlacementMode = useProductEditorStore((s) => s.hotspotPlacementMode);
  const movingHotspotLocalId = useProductEditorStore((s) => s.movingHotspotLocalId);
  const setHotspotPlacementMode = useProductEditorStore((s) => s.setHotspotPlacementMode);
  const stopMovingHotspot = useProductEditorStore((s) => s.stopMovingHotspot);
  const editorFocusRequest = useProductEditorStore((s) => s.editorFocusRequest);
  const clearEditorFocusRequest = useProductEditorStore((s) => s.clearEditorFocusRequest);
  const replayIntro  = useProductEditorStore((s) => s.replayIntro);
  const previewMode = editorMode === "preview";
  const previewModelUrl = draftConfig.modelUrl ?? productMeta?.modelUrl ?? null;
  const previewProductMeta = useMemo(() => ({
    id: storeProductId,
    name: productMeta?.name,
    modelUrl: productMeta?.modelUrl ?? null,
  }), [productMeta?.modelUrl, productMeta?.name, storeProductId]);

  useEffect(() => {
    onDocumentTitleChange?.(!loading && !loadError ? productMeta?.name : null);
  }, [loadError, loading, onDocumentTitleChange, productMeta?.name]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const data = await getProductEditorData(productId, adminApiKey, { signal: controller.signal });
        init(
          data.product.id,
          { name: data.product.name, status: data.product.status, modelUrl: data.product.modelUrl ?? null, publishedAt: data.product.publishedAt ?? null },
          data.draft?.configSnapshot ?? null,
          data.publishedConfig ?? null,
          data.checklist ?? null,
          data.product.slug ?? null,
          data.draft?.previewToken ?? null,
          adminApiKey,
          data.hotspotClickCounts ?? {},
        );
        setLoadError(null);
      } catch (err) {
        if (err.name !== "AbortError") setLoadError(err);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [productId, adminApiKey, init, loadAttempt]);

  useEffect(() => {
    const handler = (e) => {
      if (isDirty) { e.preventDefault(); e.returnValue = ""; }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // Replay intro animation when entering Preview mode (not on initial mount)
  const didMountRef = useRef(false);
  useEffect(() => {
    if (!didMountRef.current) { didMountRef.current = true; return; }
    if (editorMode === "preview") replayIntro();
  }, [editorMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(e) {
      const command = resolveProductEditorCommandShortcut(e, {
        hasActiveTool: hotspotPlacementMode !== "idle" || Boolean(movingHotspotLocalId),
      });
      if (!command) return;
      e.preventDefault();
      if (command === "undo") undoDraft();
      if (command === "redo") redoDraft();
      if (command === "save") triggerSave();
      if (command.startsWith("workspace:")) setEditorMode(command.slice("workspace:".length));
      if (command === "cancel-tool") {
        setHotspotPlacementMode("idle");
        stopMovingHotspot();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [hotspotPlacementMode, movingHotspotLocalId, redoDraft, setEditorMode, setHotspotPlacementMode, stopMovingHotspot, triggerSave, undoDraft]);

  useEffect(() => {
    if (!editorFocusRequest?.target) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const selector = `[data-editor-focus="${CSS.escape(editorFocusRequest.target)}"]`;
      const target = document.querySelector(`.pe-shell ${selector}`);
      target?.focus({ preventScroll: false });
      target?.scrollIntoView({ block: "nearest" });
      clearEditorFocusRequest();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [clearEditorFocusRequest, editorFocusRequest]);

  async function handleNavigateAway(path) {
    if (isDirty) {
      const result = await triggerSave();
      if (!result?.ok) {
        setNavigationSaveError(t("autosaveFailed"));
        return;
      }
    }
    setNavigationSaveError(null);
    onNavigate(path);
  }

  async function handlePublished() {
    const closeOnPublish = new URLSearchParams(search).get("closeOnPublish") === "1";
    if (closeOnPublish && window.opener) {
      window.close();
      return;
    }
    try {
      const data = await getProductEditorData(productId, adminApiKey);
      init(
        data.product.id,
        { name: data.product.name, status: data.product.status, modelUrl: data.product.modelUrl ?? null, publishedAt: data.product.publishedAt ?? null },
        data.draft?.configSnapshot ?? null,
        data.publishedConfig ?? null,
        data.checklist ?? null,
        data.product.slug ?? null,
        data.draft?.previewToken ?? null,
        adminApiKey,
        data.hotspotClickCounts ?? {},
        data.draft?.revision ?? null,
      );
    } catch {
      // PublishButton already shows its own error; silently skip re-init on network failure
    }
  }

  async function handleReloadLatestDraft() {
    setConflictBusy(true);
    try {
      await reloadLatestDraft();
    } finally {
      setConflictBusy(false);
    }
  }

  async function handleKeepMyChanges() {
    setConflictBusy(true);
    try {
      await keepChangesAfterConflict();
    } finally {
      setConflictBusy(false);
    }
  }

  if (loading) {
    return <EditorSkeleton />;
  }

  if (loadError) {
    return (
      <div className="pe-loading">
        <AdminError error={loadError} />
        <button
          type="button"
          className="pe-btn pe-btn--primary"
          data-testid="product-editor-retry"
          onClick={() => {
            setLoading(true);
            setLoadError(null);
            setLoadAttempt((attempt) => attempt + 1);
          }}
        >
          {t("retry")}
        </button>
        <button type="button" onClick={() => onNavigate("/admin/products")}>{t("backToProducts")}</button>
      </div>
    );
  }

  const leftSidebar = (
    <div className="pe-left-sidebar">
      <EditorModeTabs />
      <div
        className="pe-left-panels"
        id="product-editor-workspace-panel"
        role="region"
        aria-label={t(EDITOR_MODE_PANEL_LABEL_KEYS[editorMode] ?? "workspaceNavigation.ariaLabel")}
        tabIndex={-1}
        data-editor-focus={EDITOR_MODE_FOCUS_TARGETS[editorMode]}
      >
        {editorMode === "asset" && <AssetPanel adminApiKey={adminApiKey} />}
        {editorMode === "settings" && <SettingsPanel adminApiKey={adminApiKey} onNavigate={handleNavigateAway} />}
        {editorMode === "view" && <SettingsPanel adminApiKey={adminApiKey} onNavigate={handleNavigateAway} workspace="view" />}
        {editorMode === "gallery" && <GalleryPanel adminApiKey={adminApiKey} />}
        {editorMode === "variants" && <VariantsPanel />}
        {editorMode === "intro" && <IntroPanel />}
        {editorMode === "hotspot" && <HotspotPanel />}
        {previewMode && (
          <div className="pe-panel pe-panel--preview-workspace">
            <span className="pe-draft-badge">{t("draftBadge")}</span>
            <h3 className="pe-panel-title">{t("previewPanelTitle")}</h3>
            <p className="pe-muted">{t("previewModeHint")}</p>
            <button type="button" className="pe-btn" onClick={exitPreview}>{t("exitPreview")}</button>
          </div>
        )}
      </div>
    </div>
  );

  const center = (
    <>
      <CanvasErrorBoundary t={t}>
        {navigationSaveError && (
          <div className="pe-error pe-editor-save-error" role="alert">
            {navigationSaveError}
          </div>
        )}
        <Suspense fallback={<div className="pe-canvas-loading pe-shimmer" />}>
          {previewMode ? (
            <ProductViewerExperience
              mode="admin-preview"
              modelUrl={previewModelUrl}
              productMeta={previewProductMeta}
              sourceConfig={draftConfig}
            />
          ) : (
            <ProductEditorCanvas />
          )}
        </Suspense>
      </CanvasErrorBoundary>
      <CanvasToolbar />
      <EditorUndoToast />
    </>
  );

  return (
    <>
      {autosaveStatus === "conflict" && (
        <Modal
          title={t("conflictBanner.title")}
          size="sm"
          dismissable={false}
          showCloseButton={false}
          footer={
            <>
              <button type="button" disabled={conflictBusy} onClick={handleReloadLatestDraft}>
                {t("conflictBanner.reloadLatest")}
              </button>
              <button type="button" className="admin-danger-button" disabled={conflictBusy} onClick={handleKeepMyChanges}>
                {t("conflictBanner.keepMyChanges")}
              </button>
            </>
          }
        >
          <p className="admin-dialog-desc">{t("conflictBanner.description")}</p>
        </Modal>
      )}
      <EditorLayout
        header={
          <EditorHeader
            adminApiKey={adminApiKey}
            onNavigate={handleNavigateAway}
            onPublished={handlePublished}
            me={me}
          />
        }
        leftSidebar={leftSidebar}
        center={center}
        preview={previewMode}
        rightPanel={<RightPanel adminApiKey={adminApiKey} />}
      />
    </>
  );
}

const EDITOR_MODE_FOCUS_TARGETS = {
  asset: "model",
  settings: "appearance",
  view: "view",
  gallery: "media",
  variants: "variants",
  hotspot: "annotations",
  intro: "presentation",
};

const EDITOR_MODE_PANEL_LABEL_KEYS = {
  asset: "workspaceNavigation.items.model",
  variants: "workspaceNavigation.items.variants",
  settings: "workspaceNavigation.items.appearance",
  view: "workspaceNavigation.items.view",
  gallery: "workspaceNavigation.items.media",
  hotspot: "workspaceNavigation.items.hotspots",
  intro: "workspaceNavigation.items.intro",
};
