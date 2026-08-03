import { RefreshCw, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ProductViewerExperience } from "../../viewer/ProductViewerExperience";
import { fetchPublishedProductConfig } from "../../public/publicApi";

export function ProductModalOverlay({ placement, onClose }) {
  const { t } = useTranslation("viewer");
  const productId = placement?.linkedProductId;
  const titleId = useId();
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const previousFocusRef = useRef(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [state, setState] = useState({ product: null, loading: true, error: null });

  const productName = state.product?.name
    ?? placement?.instanceLabel
    ?? placement?.linkedProduct?.name
    ?? t("productModal.ariaLabel");

  useEffect(() => {
    if (!productId) return undefined;
    previousFocusRef.current = document.activeElement;
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (!dialog.open) dialog.showModal();
    closeButtonRef.current?.focus();

    function handleCancel(event) {
      event.preventDefault();
      onClose();
    }

    dialog.addEventListener("cancel", handleCancel);
    return () => {
      dialog.removeEventListener("cancel", handleCancel);
      if (dialog.open) dialog.close();
      previousFocusRef.current?.focus?.();
    };
  }, [onClose, productId]);

  useEffect(() => {
    if (!productId) return;
    const controller = new AbortController();
    fetchPublishedProductConfig(productId, { signal: controller.signal })
      .then((product) => setState({ product, loading: false, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ product: null, loading: false, error });
      });
    return () => controller.abort();
  }, [productId, retryNonce]);

  if (!productId) return null;

  function retryLoad() {
    setState({ product: null, loading: true, error: null });
    setRetryNonce((value) => value + 1);
  }

  return (
    <dialog
      aria-labelledby={titleId}
      className="v2-modal-overlay"
      onClick={(event) => event.target === event.currentTarget && onClose()}
      ref={dialogRef}
    >
      <div className="v2-modal-shell">
        <header className="v2-modal-header">
          <h2 id={titleId}>{productName}</h2>
          <button
            aria-label={t("productModal.close")}
            className="v2-modal-close"
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            <X aria-hidden="true" size={20} />
          </button>
        </header>
        <div className="v2-modal-content">
          {state.loading && (
            <div aria-live="polite" className="v2-modal-status" role="status">
              <span aria-hidden="true" className="v2-loading-spinner" />
              <span>{t("productModal.loading")}</span>
            </div>
          )}
          {state.error && (
            <div className="v2-modal-status v2-modal-status--error" role="alert">
              <span>{t("productModal.loadError")}</span>
              <button onClick={retryLoad} type="button">
                <RefreshCw aria-hidden="true" size={15} />
                {t("productModal.retry")}
              </button>
            </div>
          )}
          {state.product && <ProductViewerExperience mode="showroom-modal" sourceConfig={state.product} />}
        </div>
      </div>
    </dialog>
  );
}
