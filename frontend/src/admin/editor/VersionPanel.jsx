import { useState } from "react";
import { useTranslation } from "react-i18next";
import { revertProductDraft } from "../adminApi";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function VersionPanel({ adminApiKey }) {
  const { t, i18n } = useTranslation("editor");
  const productId = useProductEditorStore((s) => s.productId);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const publishedConfigSnapshot = useProductEditorStore((s) => s.publishedConfigSnapshot);
  const init = useProductEditorStore((s) => s.init);
  const triggerValidate = useProductEditorStore((s) => s.triggerValidate);
  const [reverting, setReverting] = useState(false);
  const [revertError, setRevertError] = useState(null);

  const publishedAt = productMeta?.publishedAt ?? publishedConfigSnapshot?.publishedAt ?? null;

  async function handleRevert() {
    if (!publishedConfigSnapshot || reverting) return;
    if (!confirm(t("versionPanel.confirmRevert"))) return;
    setReverting(true);
    setRevertError(null);
    try {
      const body = await revertProductDraft(productId, adminApiKey);
      init(productId, productMeta, body.configSnapshot, publishedConfigSnapshot, null, body.configSnapshot?.slug ?? null, null, null, {}, body.revision ?? null);
      triggerValidate();
    } catch (err) {
      setRevertError(err.message);
    } finally {
      setReverting(false);
    }
  }

  return (
    <div className="pe-panel pe-panel--version">
      <h3 className="pe-panel-title">{t("versionPanel.title")}</h3>
      {publishedAt
        ? (
          <div>
            <p className="pe-muted">{t("versionPanel.lastPublished", { time: formatRelative(t, i18n.language, publishedAt) })}</p>
            <button type="button" className="pe-btn pe-btn--secondary" disabled={reverting} onClick={handleRevert}>
              {reverting ? t("versionPanel.reverting") : t("versionPanel.revertToPublished")}
            </button>
            {revertError && <p className="pe-error" role="alert">{revertError}</p>}
          </div>
        )
        : <p className="pe-muted">{t("versionPanel.neverPublished")}</p>
      }
    </div>
  );
}

function formatRelative(t, language, value) {
  if (!value) return "-";
  try {
    const ms = Date.now() - new Date(value).getTime();
    const minutes = Math.floor(ms / 60_000);
    if (minutes < 1) return t("versionPanel.justNow");
    if (minutes < 60) return t("versionPanel.minutesAgo", { count: minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return t("versionPanel.hoursAgo", { count: hours });
    const days = Math.floor(hours / 24);
    if (days < 30) return t("versionPanel.daysAgo", { count: days });
    return new Date(value).toLocaleDateString(language);
  } catch {
    return "-";
  }
}
