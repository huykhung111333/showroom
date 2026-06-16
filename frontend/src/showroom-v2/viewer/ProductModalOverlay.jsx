import { lazy, Suspense, useEffect } from "react";
import { X } from "lucide-react";

// Load ShowroomBootstrap lazily to avoid bundling all of V1 into the viewer chunk
const ShowroomBootstrap = lazy(() =>
  import("../../ShowroomBootstrap").then((m) => ({ default: m.ShowroomBootstrap })),
);

/**
 * Full-screen modal that mounts the V1 ShowroomBootstrap for a specific product.
 * The V2 canvas remains mounted behind the overlay (preserveDrawingBuffer=true keeps it alive).
 */
export function ProductModalOverlay({ placement, onClose }) {
  const productId = placement?.productId ?? placement?.product?.id;

  // ESC closes the modal
  useEffect(() => {
    function onKey(e) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Prevent body scroll while modal is open
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  // Re-lock pointer when the modal closes
  // (the viewer will request pointer lock again once modal unmounts)

  if (!placement?.isInteractive || !productId) return null;

  return (
    <div
      className="v2-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Product showroom"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="v2-modal-content"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="v2-modal-close"
          aria-label="Close product showroom"
          onClick={onClose}
        >
          <X size={20} />
        </button>

        <Suspense fallback={<div className="v2-modal-loading">Loading product…</div>}>
          <ShowroomBootstrap
            requestedProductId={productId}
            initialOverrides={placement?.overrides ?? null}
            inModal
          />
        </Suspense>
      </div>
    </div>
  );
}
