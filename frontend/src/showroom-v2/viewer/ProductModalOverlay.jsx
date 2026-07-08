import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ProductViewerExperience } from "../../viewer/ProductViewerExperience";
import { fetchPublishedProductConfig } from "../../public/publicApi";

export function ProductModalOverlay({ placement, onClose }) {
  const { t } = useTranslation("viewer");
  const productId = placement?.linkedProductId;
  const [state, setState] = useState({ product: null, loading: true, error: null });

  useEffect(() => {
    if (!productId) return;
    const controller = new AbortController();
    fetchPublishedProductConfig(productId, { signal: controller.signal })
      .then((product) => setState({ product, loading: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ product: null, loading: false, error });
      });
    return () => controller.abort();
  }, [productId]);

  useEffect(() => {
    function onKey(event) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!productId) return null;

  return (
    <div className="v2-modal-overlay" role="dialog" aria-modal="true" aria-label={t("productModal.ariaLabel")} onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="v2-modal-shell">
        <button type="button" className="v2-modal-close" aria-label={t("productModal.close")} onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
        <div className="v2-modal-content" onClick={(event) => event.stopPropagation()}>
          {state.loading && <div className="v2-modal-loading">{t("productModal.loading")}</div>}
          {state.error && <div className="v2-modal-loading">{t("productModal.loadError")}</div>}
          {state.product && <ProductViewerExperience sourceConfig={state.product} />}
        </div>
      </div>
    </div>
  );
}
