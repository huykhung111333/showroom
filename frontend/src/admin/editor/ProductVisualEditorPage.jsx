import { useEffect, useState } from "react";
import { AdminError } from "../AdminCommon";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorLayout } from "./EditorLayout";
import { EditorHeader } from "./EditorHeader";
import { EditorModeTabs } from "./EditorModeTabs";
import { AssetPanel } from "./AssetPanel";
import { RightPanel } from "./RightPanel";

export function ProductVisualEditorPage({ productId, adminApiKey, onNavigate }) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const init = useProductEditorStore((s) => s.init);
  const isDirty = useProductEditorStore((s) => s.isDirty);
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const triggerSave = useProductEditorStore((s) => s._triggerImmediateSave);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/admin/products/${productId}/editor`, {
          headers: { Authorization: `Bearer ${adminApiKey}` },
          signal: controller.signal,
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw Object.assign(new Error(body.message ?? `Load failed: ${response.status}`), { status: response.status });
        }
        const data = await response.json();
        init(
          data.product.id,
          { name: data.product.name, status: data.product.status },
          data.draft?.configSnapshot ?? null,
          data.publishedConfig ?? null,
          data.checklist ?? null,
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

  async function handleNavigateAway(path) {
    if (isDirty) {
      await triggerSave();
    }
    onNavigate(path);
  }

  function handlePublished(updatedProduct) {
    init(
      updatedProduct.id,
      { name: updatedProduct.name, status: updatedProduct.status },
      updatedProduct.draft?.configSnapshot ?? null,
      updatedProduct.publishedConfig ?? null,
      null,
    );
  }

  if (loading) {
    return <div className="pe-loading"><p className="pe-muted">Loading editor…</p></div>;
  }

  if (loadError) {
    return (
      <div className="pe-loading">
        <AdminError error={loadError} />
        <button type="button" onClick={() => onNavigate("/admin/products")}>← Back to Products</button>
      </div>
    );
  }

  const leftSidebar = (
    <div className="pe-left-sidebar">
      <EditorModeTabs />
      <div className="pe-left-panels">
        {editorMode === "asset" && <AssetPanel adminApiKey={adminApiKey} />}
        {editorMode === "settings" && (
          <div className="pe-panel pe-panel--placeholder">
            <h3 className="pe-panel-title">Scene Settings</h3>
            <p className="pe-muted">Visual settings coming in Phase 2.</p>
          </div>
        )}
        {editorMode === "hotspot" && (
          <div className="pe-panel pe-panel--placeholder">
            <h3 className="pe-panel-title">Hotspots</h3>
            <p className="pe-muted">Hotspot editor coming in Phase 3.</p>
          </div>
        )}
        {editorMode === "tour" && (
          <div className="pe-panel pe-panel--placeholder">
            <h3 className="pe-panel-title">Tour Guide</h3>
            <p className="pe-muted">Tour editor coming in Phase 4.</p>
          </div>
        )}
        {editorMode === "preview" && (
          <div className="pe-panel pe-panel--placeholder">
            <h3 className="pe-panel-title">Preview</h3>
            <p className="pe-muted">Preview mode coming in Phase 2.</p>
          </div>
        )}
      </div>
    </div>
  );

  const center = (
    <div className="pe-canvas-placeholder">
      <p className="pe-muted">3D Preview — Phase 2</p>
    </div>
  );

  return (
    <EditorLayout
      header={
        <EditorHeader
          adminApiKey={adminApiKey}
          onNavigate={handleNavigateAway}
          onPublished={handlePublished}
        />
      }
      leftSidebar={leftSidebar}
      center={center}
      rightPanel={<RightPanel adminApiKey={adminApiKey} />}
    />
  );
}
