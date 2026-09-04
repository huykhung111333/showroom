import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, MoreHorizontal, Save, X } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { ShortcutHelp } from "../AdminCommon.jsx";
import { AutosaveIndicator } from "./AutosaveIndicator";
import { PublishButton } from "./PublishButton";
import { EditorCommandPalette } from "./EditorCommandPalette";
import { getProductEditorShortcutHelp } from "./productEditorCommands";

export function EditorHeader({ adminApiKey, onNavigate, onPublished, me }) {
  const { t } = useTranslation("editor");
  const editorShortcuts = [
    ...getProductEditorShortcutHelp(t),
    { key: "Ctrl/Cmd+K", desc: t("shortcuts.commandPalette") },
  ];
  const productId = useProductEditorStore((s) => s.productId);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const draftName = useProductEditorStore((s) => s.draftConfig.name);
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);
  const exitPreview = useProductEditorStore((s) => s.exitPreview);
  const modelAssetId = useProductEditorStore((s) => s.draftConfig.modelAssetId);
  const checklist = useProductEditorStore((s) => s.checklist);
  const triggerSave = useProductEditorStore((s) => s._triggerImmediateSave);
  const [saveError, setSaveError] = useState(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const productName = draftName || productMeta?.name || t("untitledProduct");
  const workspaceStatusTone = checklist?.valid && modelAssetId ? "success" : "warning";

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
        <div className="pe-topbar-utilities">
          <EditorCommandPalette />
          <ShortcutHelp shortcuts={editorShortcuts} />
        </div>
      </div>

      <div className="pe-topbar-title" title={productName}>
        {productName}
      </div>

      <div className="pe-topbar-right">
        <button
          type="button"
          className={`pe-header-btn pe-workspace-overflow pe-workspace-overflow--${workspaceStatusTone}`}
          onClick={() => {
            setActionsOpen(false);
            setStatusOpen((open) => !open);
          }}
          aria-expanded={statusOpen}
          aria-controls="product-workspace-status"
        >
          {t("workspaceStatus")}
        </button>
        {editorMode === "preview" ? (
          <button type="button" className="pe-header-btn" onClick={exitPreview}>
            {t("exitPreview")}
          </button>
        ) : (
          <div className="pe-topbar-actions">
            <button
              type="button"
              className="pe-header-btn"
              aria-expanded={actionsOpen}
              aria-controls="product-secondary-actions"
              onClick={() => {
                setStatusOpen(false);
                setActionsOpen((open) => !open);
              }}
            >
              <MoreHorizontal size={16} /> {t("moreActions")}
            </button>
            {actionsOpen && (
              <div id="product-secondary-actions" className="pe-topbar-actions-menu" role="group" aria-label={t("moreActions")}>
                <button type="button" className="pe-header-btn" onClick={() => { setEditorMode("preview"); setActionsOpen(false); }}>
                  {t("previewDraft")}
                </button>
                {productMeta?.publishedAt && (
                  <button type="button" className="pe-header-btn pe-header-btn--secondary" onClick={() => { openPublishedViewer(); setActionsOpen(false); }}>
                    <ExternalLink size={14} /> {t("openPublishedViewer")}
                  </button>
                )}
                <button type="button" className="pe-header-btn" onClick={() => { handleSave(); setActionsOpen(false); }}>
                  <Save size={14} /> {t("save")}
                </button>
              </div>
            )}
          </div>
        )}
        {saveError && <span className="pe-publish-error" role="alert">{saveError}</span>}
        <PublishButton adminApiKey={adminApiKey} onPublished={onPublished} me={me} />
      </div>
      {statusOpen && (
        <div
          id="product-workspace-status"
          className="pe-workspace-status-popover"
          role="dialog"
          aria-label={t("workspaceStatus")}
          onKeyDown={(event) => {
            if (event.key === "Escape") setStatusOpen(false);
          }}
        >
          <div className="pe-workspace-status-popover__header">
            <strong>{t("workspaceStatus")}</strong>
            <button type="button" className="pe-topbar-icon-btn" onClick={() => setStatusOpen(false)} aria-label={t("close")}>
              <X size={15} />
            </button>
          </div>
          <div className={`pe-workspace-status-row pe-workspace-status-row--${checklist?.valid ? "success" : "warning"}`}>
            <span>{t("publishLabel")}</span>
            <strong>{checklist?.valid ? t("ready") : t("issues")}</strong>
          </div>
          <div className={`pe-workspace-status-row pe-workspace-status-row--${modelAssetId ? "success" : "warning"}`}>
            <span>{t("modelLabel")}</span>
            <strong>{modelAssetId ? t("ready") : t("missing")}</strong>
          </div>
        </div>
      )}
    </header>
  );
}
