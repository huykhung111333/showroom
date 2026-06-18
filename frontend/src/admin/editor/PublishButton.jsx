import { useState } from "react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function PublishButton({ adminApiKey, onPublished }) {
  const productId = useProductEditorStore((s) => s.productId);
  const checklist = useProductEditorStore((s) => s.checklist);
  const setChecklist = useProductEditorStore((s) => s.setChecklist);
  const productMeta = useProductEditorStore((s) => s.productMeta);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState(null);

  const isPublished = productMeta?.status === "PUBLISHED";
  const canPublish = checklist?.valid === true;
  const blockingErrors = checklist?.errors ?? [];

  async function handlePublish() {
    if (!canPublish || publishing) return;
    setPublishing(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/products/${productId}/publish`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminApiKey}`,
        },
      });
      const body = await response.json();
      if (!response.ok) {
        const msgs = body.details?.validationErrors?.map((e) => e.message) ?? [body.message];
        setError(msgs.join("; "));
        setChecklist({ valid: false, errors: body.details?.validationErrors ?? [], warnings: checklist?.warnings ?? [] });
        return;
      }
      onPublished?.(body);
    } catch (err) {
      setError(err.message);
    } finally {
      setPublishing(false);
    }
  }

  const tooltipText = !canPublish && blockingErrors.length > 0
    ? blockingErrors.map((e) => e.message).join(" · ")
    : undefined;

  return (
    <div className="pe-publish-btn-wrap">
      <button
        type="button"
        className="pe-publish-btn"
        disabled={!canPublish || publishing}
        title={tooltipText}
        onClick={handlePublish}
      >
        {publishing ? "Publishing…" : isPublished ? "Republish" : "Publish"}
      </button>
      {error && <p className="pe-publish-error" role="alert">{error}</p>}
    </div>
  );
}
