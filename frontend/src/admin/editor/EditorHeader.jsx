import { useState } from "react";
import { ExternalLink, Save } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { AutosaveIndicator } from "./AutosaveIndicator";
import { PublishButton } from "./PublishButton";

export function EditorHeader({ adminApiKey, onNavigate, onPublished }) {
  const productId = useProductEditorStore((s) => s.productId);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const draftName = useProductEditorStore((s) => s.draftConfig.name);
  const draftPreviewToken = useProductEditorStore((s) => s.draftPreviewToken);
  const modelAssetId = useProductEditorStore((s) => s.draftConfig.modelAssetId);
  const checklist = useProductEditorStore((s) => s.checklist);
  const triggerSave = useProductEditorStore((s) => s._triggerImmediateSave);
  const [saveError, setSaveError] = useState(null);
  const productName = draftName || productMeta?.name || "Untitled product";

  async function handleSave() {
    setSaveError(null);
    const result = await triggerSave();
    if (!result?.ok) setSaveError("Save failed");
  }

  function openPreview() {
    if (!productId) return;
    const query = draftPreviewToken ? `?preview=${encodeURIComponent(draftPreviewToken)}` : "";
    // /products/:id is the lightweight public Detail page, not the 3D
    // viewer - point at /view so this still opens directly into the live
    // 3D preview.
    window.open(`/products/${encodeURIComponent(productId)}/view${query}`, "_blank", "noopener,noreferrer");
  }

  return (
    <header className="pe-topbar">
      <div className="pe-topbar-left">
        <button
          type="button"
          className="pe-back-btn"
          onClick={() => onNavigate("/admin/products")}
          title="Back to products"
        >
          &lt;- Back
        </button>
        <AutosaveIndicator />
      </div>

      <div className="pe-topbar-title" title={productName}>
        {productName}
      </div>

      <div className="pe-topbar-right">
        <div className="pe-workspace-status" aria-label="Product editor status">
          <span className={`pe-workspace-chip pe-workspace-chip--${checklist?.valid ? "success" : "warning"}`}>
            Publish: {checklist?.valid ? "Ready" : "Issues"}
          </span>
          <span className={`pe-workspace-chip pe-workspace-chip--${modelAssetId ? "success" : "warning"}`}>
            Model: {modelAssetId ? "Ready" : "Missing"}
          </span>
        </div>
        {saveError && <span className="pe-publish-error" role="alert">{saveError}</span>}
        <button type="button" className="pe-header-btn" onClick={openPreview}>
          <ExternalLink size={14} /> Preview
        </button>
        <button type="button" className="pe-header-btn" onClick={handleSave}>
          <Save size={14} /> Save
        </button>
        <PublishButton adminApiKey={adminApiKey} onPublished={onPublished} />
      </div>
    </header>
  );
}
