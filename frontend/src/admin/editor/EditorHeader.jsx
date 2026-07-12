import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, Save } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { ShortcutHelp } from "../AdminCommon.jsx";
import { AutosaveIndicator } from "./AutosaveIndicator";
import { PublishButton } from "./PublishButton";

export function EditorHeader({ adminApiKey, onNavigate, onPublished, me }) {
  const { t } = useTranslation("editor");
  const editorShortcuts = [
    { key: "Ctrl/Cmd+S", desc: t("shortcuts.save") },
    { key: "H", desc: t("shortcuts.hotspotMode") },
    { key: "T", desc: t("shortcuts.tourMode") },
    { key: "V", desc: t("shortcuts.variantsMode") },
    { key: "P", desc: t("shortcuts.openPreview") },
    { key: "Escape", desc: t("shortcuts.backToSettings") },
  ];
  const productId = useProductEditorStore((s) => s.productId);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const draftName = useProductEditorStore((s) => s.draftConfig.name);
  const draftPreviewToken = useProductEditorStore((s) => s.draftPreviewToken);
  const modelAssetId = useProductEditorStore((s) => s.draftConfig.modelAssetId);
  const checklist = useProductEditorStore((s) => s.checklist);
  const triggerSave = useProductEditorStore((s) => s._triggerImmediateSave);
  const [saveError, setSaveError] = useState(null);
  const productName = draftName || productMeta?.name || t("untitledProduct");

  async function handleSave() {
    setSaveError(null);
    const result = await triggerSave();
    if (!result?.ok) setSaveError(t("saveFailed"));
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
          title={t("backToProductsTitle")}
        >
          &lt;- {t("back")}
        </button>
        <AutosaveIndicator />
      </div>

      <div className="pe-topbar-title" title={productName}>
        {productName}
      </div>

      <div className="pe-topbar-right">
        <div className="pe-workspace-status" aria-label={t("statusAriaLabel")}>
          <span className={`pe-workspace-chip pe-workspace-chip--${checklist?.valid ? "success" : "warning"}`}>
            {t("publishLabel")}: {checklist?.valid ? t("ready") : t("issues")}
          </span>
          <span className={`pe-workspace-chip pe-workspace-chip--${modelAssetId ? "success" : "warning"}`}>
            {t("modelLabel")}: {modelAssetId ? t("ready") : t("missing")}
          </span>
        </div>
        {saveError && <span className="pe-publish-error" role="alert">{saveError}</span>}
        <button type="button" className="pe-header-btn" onClick={openPreview}>
          <ExternalLink size={14} /> {t("preview")}
        </button>
        <button type="button" className="pe-header-btn" onClick={handleSave}>
          <Save size={14} /> {t("save")}
        </button>
        <PublishButton adminApiKey={adminApiKey} onPublished={onPublished} me={me} />
        <ShortcutHelp shortcuts={editorShortcuts} />
      </div>
    </header>
  );
}
