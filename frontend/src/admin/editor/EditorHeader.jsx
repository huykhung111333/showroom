import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, Save } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { ShortcutHelp } from "../AdminCommon.jsx";
import { AutosaveIndicator } from "./AutosaveIndicator";
import { PublishButton } from "./PublishButton";
import { EditorCommandPalette } from "./EditorCommandPalette";

export function EditorHeader({ adminApiKey, onNavigate, onPublished, me }) {
  const { t } = useTranslation("editor");
  const editorShortcuts = [
    { key: "Ctrl/Cmd+S", desc: t("shortcuts.save") },
    { key: "Ctrl/Cmd+Z", desc: t("shortcuts.undo") },
    { key: "Ctrl/Cmd+Shift+Z", desc: t("shortcuts.redo") },
    { key: "H", desc: t("shortcuts.hotspotMode") },
    { key: "V", desc: t("shortcuts.variantsMode") },
    { key: "P", desc: t("shortcuts.openPreview") },
    { key: "Ctrl/Cmd+K", desc: t("shortcuts.commandPalette") },
    { key: "Escape", desc: t("shortcuts.cancelTool") },
  ];
  const productId = useProductEditorStore((s) => s.productId);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const draftName = useProductEditorStore((s) => s.draftConfig.name);
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);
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

  function openPublishedViewer() {
    if (!productId) return;
    window.open(`/products/${encodeURIComponent(productId)}/view`, "_blank", "noopener,noreferrer");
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
        <button type="button" className="pe-header-btn" onClick={() => setEditorMode(editorMode === "preview" ? "settings" : "preview")}>
          {editorMode === "preview" ? t("exitPreview") : t("previewDraft")}
        </button>
        {productMeta?.publishedAt && (
          <button type="button" className="pe-header-btn pe-header-btn--secondary" onClick={openPublishedViewer}>
            <ExternalLink size={14} /> {t("openPublishedViewer")}
          </button>
        )}
        <button type="button" className="pe-header-btn" onClick={handleSave}>
          <Save size={14} /> {t("save")}
        </button>
        <PublishButton adminApiKey={adminApiKey} onPublished={onPublished} me={me} />
        <EditorCommandPalette />
        <ShortcutHelp shortcuts={editorShortcuts} />
      </div>
    </header>
  );
}
