import { ConfirmDialog, Modal } from "../AdminCommon";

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
  onDiscardAndUnpublish,
  onSaveAndUnpublish,
  pendingWork,
  unpublishBusy,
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
        <Modal
          title={t("shell.showroomChangedElsewhere")}
          dismissable={false}
          showCloseButton={false}
          footer={
            <>
              <button type="button" disabled={conflictBusy} onClick={reloadLatestDraft}>
                {t("shell.reloadLatest")}
              </button>
              <button type="button" className="admin-danger-button" disabled={conflictBusy} onClick={keepMyChanges}>
                {t("shell.overwriteLatestDraft")}
              </button>
            </>
          }
        >
          <p className="admin-dialog-desc">{t("shell.conflictDescription")}</p>
        </Modal>
      )}
      {confirmUnpublish && (
        pendingWork?.atRisk ? (
          <Modal
            title={t("shell.unpublishTitle")}
            onClose={onCancelUnpublish}
            dismissable={!unpublishBusy}
            showCloseButton={!unpublishBusy}
            footer={
              <>
                <button type="button" disabled={unpublishBusy} onClick={onCancelUnpublish}>{t("shell.cancel")}</button>
                <button type="button" className="admin-danger-button" disabled={unpublishBusy} onClick={onDiscardAndUnpublish}>
                  {t("shell.discardAndUnpublish")}
                </button>
                <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" disabled={unpublishBusy} onClick={onSaveAndUnpublish}>
                  {unpublishBusy ? t("shell.unpublishingEllipsis") : t("shell.saveAndUnpublish")}
                </button>
              </>
            }
          >
            <p className="admin-dialog-desc">{t("shell.unpublishPendingWorkDescription")}</p>
            <p className="admin-dialog-desc">{t("shell.unpublishChooseAction")}</p>
          </Modal>
        ) : (
          <ConfirmDialog
            title={t("shell.unpublishTitle")}
            description={t("shell.unpublishDescription")}
            confirmLabel={t("shell.unpublish")}
            confirmVariant="danger"
            onConfirm={onDiscardAndUnpublish}
            onCancel={onCancelUnpublish}
          />
        )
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
