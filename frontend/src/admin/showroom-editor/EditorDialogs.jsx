import { ConfirmDialog } from "../AdminCommon";

/**
 * X3 (MAINT-001): the editor's four top-level modal dialogs (leave without
 * saving, draft-revision conflict, unpublish confirmation, session expired),
 * extracted verbatim out of ShowroomEditorPage.jsx's render — no behavior
 * change, just moved. Each is self-contained (a boolean + a couple
 * callbacks), so this is the lowest-risk piece of the shell/layout
 * extraction; see tasks/plan.md Phase 6 for the full X3 sequencing notes.
 */
export function EditorDialogs({
  confirmLeave,
  onCancelLeave,
  onNavigate,
  conflict,
  conflictBusy,
  reloadLatestDraft,
  keepMyChanges,
  confirmUnpublish,
  onCancelUnpublish,
  onConfirmUnpublish,
  sessionExpired,
  onSessionExpired,
  onCancelSessionExpired,
  t,
}) {
  return (
    <>
      {confirmLeave && (
        <ConfirmDialog
          title={t("shell.leaveWithoutSavingTitle")}
          description={t("shell.leaveWithoutSavingDescription")}
          confirmLabel={t("shell.leave")}
          confirmVariant="danger"
          onConfirm={() => onNavigate("/admin/showrooms")}
          onCancel={onCancelLeave}
        />
      )}
      {conflict && (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" aria-label={t("shell.showroomChangedElsewhere")}>
          <div className="admin-dialog">
            <div className="admin-dialog-inner">
              <h3 className="admin-dialog-title">{t("shell.showroomChangedElsewhere")}</h3>
              <p className="admin-dialog-desc">
                {t("shell.conflictDescription")}
              </p>
              <div className="admin-dialog-actions">
                <button type="button" disabled={conflictBusy} onClick={reloadLatestDraft}>
                  {t("shell.reloadLatest")}
                </button>
                <button type="button" className="v2-toolbar-btn--danger" disabled={conflictBusy} onClick={keepMyChanges}>
                  {t("shell.keepMyChanges")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {confirmUnpublish && (
        <ConfirmDialog
          title={t("shell.unpublishTitle")}
          description={t("shell.unpublishDescription")}
          confirmLabel={t("shell.unpublish")}
          confirmVariant="danger"
          onConfirm={onConfirmUnpublish}
          onCancel={onCancelUnpublish}
        />
      )}
      {sessionExpired && (
        <ConfirmDialog
          title={t("shell.sessionExpiredTitle")}
          description={t("shell.sessionExpiredDescription")}
          confirmLabel={t("shell.signInAgain")}
          onConfirm={() => (onSessionExpired ? onSessionExpired() : onNavigate("/admin"))}
          onCancel={onCancelSessionExpired}
        />
      )}
    </>
  );
}
