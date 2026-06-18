import { useState } from "react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { PublishChecklist } from "./PublishChecklist";

export function RightPanel({ adminApiKey }) {
  const productId = useProductEditorStore((s) => s.productId);
  const publishedConfigSnapshot = useProductEditorStore((s) => s.publishedConfigSnapshot);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const init = useProductEditorStore((s) => s.init);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const [reverting, setReverting] = useState(false);
  const [revertError, setRevertError] = useState(null);

  async function handleRevert() {
    if (!publishedConfigSnapshot || reverting) return;
    if (!confirm("Revert all unsaved changes to the last published version?")) return;
    setReverting(true);
    setRevertError(null);
    try {
      const response = await fetch(`/api/admin/products/${productId}/revert`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminApiKey}` },
      });
      const body = await response.json();
      if (!response.ok) { setRevertError(body.message); return; }
      init(productId, productMeta, body.configSnapshot, publishedConfigSnapshot, null);
    } catch (err) {
      setRevertError(err.message);
    } finally {
      setReverting(false);
    }
  }

  return (
    <div className="pe-right-panel">
      <PublishChecklist />

      <div className="pe-panel pe-panel--version">
        <h3 className="pe-panel-title">Version</h3>
        {publishedConfigSnapshot
          ? (
            <div>
              <p className="pe-muted">Last published: {formatDate(publishedConfigSnapshot.publishedAt)}</p>
              <button type="button" disabled={reverting} onClick={handleRevert}>
                {reverting ? "Reverting…" : "Revert to published"}
              </button>
              {revertError && <p className="pe-error" role="alert">{revertError}</p>}
            </div>
          )
          : <p className="pe-muted">Never published</p>
        }
      </div>

      <div className="pe-panel pe-panel--info">
        <h3 className="pe-panel-title">Product Info</h3>
        <label className="pe-label">
          <span>Slug</span>
          <input
            value={draftConfig.slug ?? ""}
            onChange={(e) => updateConfig({ slug: e.target.value })}
            placeholder="my-product-name"
          />
        </label>
        <label className="pe-label">
          <span>Description</span>
          <textarea
            rows={3}
            value={draftConfig.description ?? ""}
            onChange={(e) => updateConfig({ description: e.target.value })}
            placeholder="Short product description"
          />
        </label>
      </div>
    </div>
  );
}

function formatDate(value) {
  if (!value) return "—";
  try { return new Date(value).toLocaleDateString(); } catch { return "—"; }
}
