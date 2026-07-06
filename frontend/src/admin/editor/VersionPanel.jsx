import { useState } from "react";
import { revertProductDraft } from "../adminApi";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function VersionPanel({ adminApiKey }) {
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
    if (!confirm("Revert all unsaved changes to the last published version?")) return;
    setReverting(true);
    setRevertError(null);
    try {
      const body = await revertProductDraft(productId, adminApiKey);
      init(productId, productMeta, body.configSnapshot, publishedConfigSnapshot, null, body.configSnapshot?.slug ?? null);
      triggerValidate();
    } catch (err) {
      setRevertError(err.message);
    } finally {
      setReverting(false);
    }
  }

  return (
    <div className="pe-panel pe-panel--version">
      <h3 className="pe-panel-title">Version</h3>
      {publishedAt
        ? (
          <div>
            <p className="pe-muted">Last published: {formatRelative(publishedAt)}</p>
            <button type="button" className="pe-btn pe-btn--secondary" disabled={reverting} onClick={handleRevert}>
              {reverting ? "Reverting..." : "Revert to published"}
            </button>
            {revertError && <p className="pe-error" role="alert">{revertError}</p>}
          </div>
        )
        : <p className="pe-muted">Never published</p>
      }
    </div>
  );
}

function formatRelative(value) {
  if (!value) return "-";
  try {
    const ms = Date.now() - new Date(value).getTime();
    const minutes = Math.floor(ms / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} day${days !== 1 ? "s" : ""} ago`;
    return new Date(value).toLocaleDateString();
  } catch {
    return "-";
  }
}
