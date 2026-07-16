import { useState } from "react";
import { useTranslation } from "react-i18next";
import { revertProductDraft } from "../adminApi";
import { ConfirmDialog } from "../AdminCommon";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function VersionPanel({ adminApiKey }) {
  const { t, i18n } = useTranslation("editor");
  const productId = useProductEditorStore((s) => s.productId);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const publishedConfigSnapshot = useProductEditorStore((s) => s.publishedConfigSnapshot);
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const draftRevision = useProductEditorStore((s) => s.draftRevision);
  const init = useProductEditorStore((s) => s.init);
  const triggerValidate = useProductEditorStore((s) => s.triggerValidate);
  const prepareForDraftReset = useProductEditorStore((s) => s.prepareForDraftReset);
  const [reverting, setReverting] = useState(false);
  const [revertError, setRevertError] = useState(null);
  const [showRevertConfirm, setShowRevertConfirm] = useState(false);

  const publishedAt = productMeta?.publishedAt ?? publishedConfigSnapshot?.publishedAt ?? null;
  const changedSections = getChangedSections(draftConfig, publishedConfigSnapshot);

  async function handleRevert() {
    if (!publishedConfigSnapshot || reverting) return;
    setShowRevertConfirm(false);
    setReverting(true);
    setRevertError(null);
    try {
      await prepareForDraftReset();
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
      {showRevertConfirm && (
        <ConfirmDialog
          title={t("versionPanel.revertDialogTitle")}
          description={t("versionPanel.confirmRevert")}
          confirmLabel={t("versionPanel.revertConfirm")}
          confirmVariant="danger"
          onConfirm={handleRevert}
          onCancel={() => setShowRevertConfirm(false)}
        />
      )}
      <h3 className="pe-panel-title">{t("versionPanel.title")}</h3>
      {publishedAt
        ? (
          <div>
            <p className="pe-muted">{t("versionPanel.lastPublished", { time: formatRelative(t, i18n.language, publishedAt) })}</p>
            <div className="pe-publish-history">
              <h4>{t("versionPanel.publishHistory")}</h4>
              <ol>
                <li>
                  <strong>{new Date(publishedAt).toLocaleString(i18n.language)}</strong>
                  <span>{t("versionPanel.publishedVersion")}</span>
                </li>
              </ol>
            </div>
            <details className="pe-publish-diff">
              <summary>{changedSections.length > 0
                ? t("versionPanel.changedSections", { count: changedSections.length })
                : t("versionPanel.noChanges")}
              </summary>
              {changedSections.length > 0 && (
                <ul>{changedSections.map((section) => <li key={section}>{formatSectionLabel(section)}</li>)}</ul>
              )}
              {draftRevision != null && <p>{t("versionPanel.draftRevision", { revision: draftRevision })}</p>}
            </details>
            <button type="button" className="pe-btn pe-btn--secondary" disabled={reverting} onClick={() => setShowRevertConfirm(true)}>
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

function getChangedSections(draftConfig, publishedConfig) {
  if (!publishedConfig || typeof publishedConfig !== "object") return [];
  const ignored = new Set(["publishedAt", "updatedAt"]);
  const keys = new Set([...Object.keys(draftConfig ?? {}), ...Object.keys(publishedConfig)]);
  return [...keys]
    .filter((key) => !ignored.has(key))
    .filter((key) => JSON.stringify(draftConfig?.[key] ?? null) !== JSON.stringify(publishedConfig?.[key] ?? null))
    .sort();
}

function formatSectionLabel(value) {
  return value.replace(/Config$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (letter) => letter.toUpperCase());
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
