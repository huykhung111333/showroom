import { Package, X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";

export function ShowroomProductListDialog({ onClose, onSelect, placements }) {
  const { t } = useTranslation("viewer");
  const titleId = useId();
  const dialogRef = useRef(null);
  const closeButtonRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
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
  }, [onClose]);

  return (
    <dialog
      aria-labelledby={titleId}
      className="v2-product-list-dialog"
      onClick={(event) => event.target === event.currentTarget && onClose()}
      ref={dialogRef}
    >
      <div className="v2-product-list-shell">
        <header>
          <div>
            <h2 id={titleId}>{t("showroomViewer.productsTitle")}</h2>
            <p>{t("showroomViewer.productsDescription")}</p>
          </div>
          <button
            aria-label={t("showroomViewer.closeProducts")}
            className="v2-product-list-close"
            onClick={onClose}
            ref={closeButtonRef}
            type="button"
          >
            <X aria-hidden="true" size={20} />
          </button>
        </header>
        <ul>
          {placements.map((placement) => {
            const name = placement.instanceLabel || placement.linkedProduct?.name || t("showroomViewer.unnamedProduct");
            return (
              <li key={placement.id}>
                <button
                  aria-label={t("showroomViewer.openNamedProduct", { name })}
                  onClick={() => onSelect(placement.id)}
                  type="button"
                >
                  <span className="v2-product-list-icon"><Package aria-hidden="true" size={17} /></span>
                  <span>{name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
