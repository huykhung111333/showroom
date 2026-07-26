/**
 * X3 (MAINT-001): the local-capture promotion status banner, extracted
 * verbatim out of ShowroomEditorPage.jsx's render — no behavior change,
 * just moved. See useLocalCapturePromotion.js for the state this renders.
 */
export function PromotionBanner({ promotionState, onRetry, onDismiss, t }) {
  if (!promotionState) return null;

  return (
    <div className="v2-promotion-banner" role="status">
      {promotionState.phase === "promoting" ? (
        <span>{t("shell.promotionUploading", { count: promotionState.total })}</span>
      ) : (
        <>
          <span>
            {t("shell.promotionResult", { succeeded: promotionState.succeeded, total: promotionState.total })}
            {promotionState.failed.length > 0 && t("shell.promotionFailedSuffix", { count: promotionState.failed.length })}
          </span>
          {promotionState.failed.length > 0 && (
            <button type="button" className="v2-toolbar-btn" onClick={onRetry}>
              {t("shell.promotionRetry")}
            </button>
          )}
          <button
            type="button"
            className="v2-save-error-dismiss"
            aria-label={t("shell.promotionDismiss")}
            onClick={onDismiss}
          >x</button>
        </>
      )}
    </div>
  );
}
