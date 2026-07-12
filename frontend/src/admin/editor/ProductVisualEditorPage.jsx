import { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AdminError } from "../AdminCommon";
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
import { TourPanel } from "./TourPanel";
import { VariantsPanel } from "./VariantsPanel";
import { IntroPanel } from "./IntroPanel";
import { CanvasToolbar } from "./CanvasToolbar";
import { ProductViewerExperience } from "../../viewer/ProductViewerExperience";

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

export function ProductVisualEditorPage({ productId, adminApiKey, onNavigate, search = "", me }) {
  const { t } = useTranslation("editor");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [navigationSaveError, setNavigationSaveError] = useState(null);
  const init = useProductEditorStore((s) => s.init);
  const isDirty = useProductEditorStore((s) => s.isDirty);
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const storeProductId = useProductEditorStore((s) => s.productId);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);
  const triggerSave  = useProductEditorStore((s) => s._triggerImmediateSave);
  const replayIntro  = useProductEditorStore((s) => s.replayIntro);
  const draftPreviewToken = useProductEditorStore((s) => s.draftPreviewToken);
  const previewMode = editorMode === "preview";
  const previewModelUrl = draftConfig.modelUrl ?? productMeta?.modelUrl ?? null;
  const previewProductMeta = useMemo(() => ({
    id: storeProductId,
    name: productMeta?.name,
    modelUrl: productMeta?.modelUrl ?? null,
  }), [productMeta?.modelUrl, productMeta?.name, storeProductId]);

  const previewUrl = useMemo(() => {
    if (!storeProductId) return null;
    const query = draftPreviewToken ? `?preview=${encodeURIComponent(draftPreviewToken)}` : "";
    // /products/:id is now the lightweight public Detail page, not the 3D
    // viewer - point straight at /view so "open preview" still lands
    // directly in the live 3D preview like before.
    return `/products/${encodeURIComponent(storeProductId)}/view${query}`;
  }, [draftPreviewToken, storeProductId]);

  const openPreviewTab = useCallback(function openPreviewTab() {
    if (previewUrl) window.open(previewUrl, "_blank", "noopener,noreferrer");
  }, [previewUrl]);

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
  }, [productId, adminApiKey, init]);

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
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;

      const isMeta = e.metaKey || e.ctrlKey;
      if (isMeta && e.key === "s") {
        e.preventDefault();
        triggerSave();
        return;
      }
      if (!isMeta) {
        if (e.key === "h" || e.key === "H") { setEditorMode("hotspot"); return; }
        if (e.key === "t" || e.key === "T") { setEditorMode("tour"); return; }
        if (e.key === "p" || e.key === "P") { openPreviewTab(); return; }
        if (e.key === "v" || e.key === "V") { setEditorMode("variants"); return; }
        if (e.key === "Escape") { setEditorMode("settings"); return; }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [openPreviewTab, triggerSave, setEditorMode]);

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
      );
    } catch {
      // PublishButton already shows its own error; silently skip re-init on network failure
    }
  }

  if (loading) {
    return <EditorSkeleton />;
  }

  if (loadError) {
    return (
      <div className="pe-loading">
        <AdminError error={loadError} />
        <button type="button" onClick={() => onNavigate("/admin/products")}>{t("backToProducts")}</button>
      </div>
    );
  }

  const leftSidebar = (
    <div className="pe-left-sidebar">
      <EditorModeTabs />
      <div className="pe-left-panels">
        {editorMode === "asset" && <AssetPanel adminApiKey={adminApiKey} />}
        {editorMode === "settings" && <SettingsPanel adminApiKey={adminApiKey} />}
        {editorMode === "gallery" && <GalleryPanel adminApiKey={adminApiKey} />}
        {editorMode === "variants" && <VariantsPanel />}
        {editorMode === "intro" && <IntroPanel />}
        {editorMode === "hotspot" && <HotspotPanel />}
        {editorMode === "tour" && <TourPanel />}
        {previewMode && (
          <div className="pe-panel pe-panel--placeholder">
            <h3 className="pe-panel-title">{t("previewPanelTitle")}</h3>
            <p className="pe-muted">{t("previewModeHint")}</p>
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
    </>
  );

  return (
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
  );
}
