import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const UNDO_TOAST_DURATION_MS = 6000;

export function EditorUndoToast() {
  const { t } = useTranslation("editor");
  const undoToast = useProductEditorStore((state) => state.undoToast);
  const undoDraft = useProductEditorStore((state) => state.undoDraft);
  const dismissUndoToast = useProductEditorStore((state) => state.dismissUndoToast);

  useEffect(() => {
    if (!undoToast) return undefined;
    const timer = window.setTimeout(dismissUndoToast, UNDO_TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [dismissUndoToast, undoToast]);

  if (!undoToast) return null;

  return (
    <div className="pe-undo-toast" role="status" aria-live="polite">
      <span>{t(undoToast.labelKey)}</span>
      <button
        type="button"
        onClick={() => {
          undoDraft();
          dismissUndoToast();
        }}
      >
        {t("undoToast.undo")}
      </button>
      <button type="button" aria-label={t("undoToast.dismiss")} onClick={dismissUndoToast}>×</button>
    </div>
  );
}
