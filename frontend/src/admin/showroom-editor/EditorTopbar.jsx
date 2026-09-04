import { ArrowLeft, Eye, EyeOff, ImagePlus, MoreHorizontal, Save, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { findActiveReview, findLastResolvedReview } from "../editor/publishReviewLogic";
import { publishActionLabelKey } from "../showroomEditorHelpers";
import { hasPendingLocalCaptures } from "../../stores/mediaGallery.js";

/**
 * X3 (MAINT-001): the editor's topbar (back/save-status, title, workspace
 * status chips, preview/save/unpublish/publish-or-review actions),
 * extracted verbatim out of ShowroomEditorPage.jsx's render — no behavior
 * change, just moved. See tasks/plan.md Phase 6 for the full X3
 * sequencing notes.
 */
export function EditorTopbar({
  back,
  autosaveStatus,
  isDirty,
  config,
  navigationStatusText,
  publishStatusText,
  sceneStatusText,
  checklist,
  sceneHealth,
  clearEditorSelection,
  onOpenReadiness,
  setLeftPanelTab,
  previewUrl,
  visitorPreviewActive,
  onToggleVisitorPreview,
  saveDraft,
  showroomMeta,
  setConfirmUnpublish,
  publishing,
  submitForReviewAllowed,
  reviews,
  submitForReview,
  directPublishAllowed,
  publish,
  generatedPreviewBusy,
  requestGeneratedPreview,
  t,
}) {
  const [actionsOpen, setActionsOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const statusFirstActionRef = useRef(null);
  const workspaceStatusTone = !checklist?.valid || checklist?.stale || ["heavy", "critical"].includes(sceneHealth?.level)
    ? "warning"
    : "success";
  useEffect(() => {
    if (!statusOpen) return;
    statusFirstActionRef.current?.focus();
  }, [statusOpen]);
  return (
    <header className="v2-editor-topbar">
      <div className="v2-topbar-left">
        <button type="button" className="v2-toolbar-btn" onClick={back}><ArrowLeft size={15} /> {t("shell.back")}</button>
        <span className={`v2-save-status v2-save-status--${autosaveStatus === "saving" ? "saving" : autosaveStatus === "conflict" ? "conflict" : isDirty ? "dirty" : "saved"}`}>
          {autosaveStatus === "saving"
            ? t("shell.savingEllipsis")
            : autosaveStatus === "conflict"
              ? t("shell.versionConflict")
              : isDirty
                // Autosave deliberately never promotes a pending capture (see
                // saveDraft) — while draftConfig still references one, the
                // generic "unsaved changes" message would be misleading since
                // autosave otherwise silently keeps everything else in sync.
                ? (hasPendingLocalCaptures(config) ? t("shell.unsavedCapture") : t("shell.unsavedChanges"))
                : t("shell.saved")}
        </span>
      </div>

      <div className="v2-editor-title">
        <strong>{config.name || t("shell.untitledShowroom")}</strong>
      </div>

      <div className="v2-topbar-right">
        <button
          type="button"
          className={`v2-toolbar-btn v2-workspace-overflow v2-workspace-overflow--${workspaceStatusTone}`}
          onClick={() => {
            setActionsOpen(false);
            setStatusOpen((open) => !open);
          }}
          aria-expanded={statusOpen}
          aria-controls="showroom-workspace-status"
        >
          {t("shell.workspaceStatus")}
        </button>
        <div className="v2-topbar-actions">
          <button
            type="button"
            className="v2-toolbar-btn"
            aria-expanded={actionsOpen}
            aria-controls="showroom-secondary-actions"
            onClick={() => {
              setStatusOpen(false);
              setActionsOpen((open) => !open);
            }}
          >
            <MoreHorizontal size={16} /> {t("shell.moreActions")}
          </button>
          {actionsOpen && (
            <div id="showroom-secondary-actions" className="v2-topbar-actions-menu" role="group" aria-label={t("shell.moreActions")}>
              <button
                type="button"
                className={`v2-toolbar-btn${visitorPreviewActive ? " v2-toolbar-btn--primary" : ""}`}
                aria-pressed={visitorPreviewActive}
                onClick={() => {
                  onToggleVisitorPreview();
                  setActionsOpen(false);
                }}
                title={t(visitorPreviewActive ? "shell.exitVisitorPreviewTitle" : "shell.visitorPreviewTitle")}
              >
                <Eye size={15} /> {t(visitorPreviewActive ? "shell.exitVisitorPreview" : "shell.visitorPreview")}
              </button>
              <a className="v2-toolbar-btn" href={previewUrl()} target="_blank" rel="noreferrer" title={t("shell.previewTitle")}>{t("shell.preview")}</a>
              <button type="button" className="v2-toolbar-btn" onClick={() => { saveDraft(true); setActionsOpen(false); }} disabled={publishing} title={t("shell.saveTitle")}>
                <Save size={15} /> {t("shell.save")}
              </button>
              {showroomMeta?.status === "PUBLISHED" && (
                <button
                  type="button"
                  className="v2-toolbar-btn"
                  onClick={() => { requestGeneratedPreview(); setActionsOpen(false); }}
                  disabled={publishing || generatedPreviewBusy}
                  title={t("shell.generatedPreviewTitle")}
                >
                  <ImagePlus size={15} /> {generatedPreviewBusy ? t("shell.generatingPreviewEllipsis") : t("shell.generatePreview")}
                </button>
              )}
              {["PUBLISHED", "UNLISTED"].includes(showroomMeta?.status) && (
                <button type="button" className="v2-toolbar-btn v2-toolbar-btn--danger" onClick={() => { setConfirmUnpublish(true); setActionsOpen(false); }} disabled={publishing} title={t("shell.unpublishTitleAction")}>
                  <EyeOff size={15} /> {t("shell.unpublish")}
                </button>
              )}
            </div>
          )}
        </div>
        {submitForReviewAllowed ? (
          (() => {
            const activeReview = findActiveReview(reviews);
            const lastResolvedReview = !activeReview ? findLastResolvedReview(reviews) : null;
            if (activeReview) {
              return (
                <span className="v2-toolbar-btn" role="status">
                  {activeReview.status === "STALE" ? t("shell.reviewStale") : t("shell.reviewPending")}
                </span>
              );
            }
            return (
              <>
                <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={submitForReview} disabled={publishing} title={t("shell.publishTitleAction")}>
                  <Send size={15} /> {publishing ? t("shell.publishingEllipsis") : t("shell.submitForReview")}
                </button>
                {lastResolvedReview?.status === "REJECTED" && (
                  <span className="v2-toolbar-btn" role="alert">{t("shell.reviewRejected")}</span>
                )}
              </>
            );
          })()
        ) : (
          directPublishAllowed && (
            <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={publish} disabled={publishing} title={t("shell.publishTitleAction")}>
              <Send size={15} /> {publishing ? t("shell.publishingEllipsis") : t(publishActionLabelKey(showroomMeta?.status))}
            </button>
          )
        )}
      </div>
      {statusOpen && (
        <div
          id="showroom-workspace-status"
          className="v2-workspace-status-popover"
          role="dialog"
          aria-label={t("shell.workspaceStatus")}
          onKeyDown={(event) => {
            if (event.key === "Escape") setStatusOpen(false);
          }}
        >
          <div className="v2-workspace-status-popover__header">
            <strong>{t("shell.workspaceStatus")}</strong>
            <button type="button" className="v2-topbar-icon-btn" onClick={() => setStatusOpen(false)} aria-label={t("shell.close")}>
              <X size={15} />
            </button>
          </div>
          <button
            ref={statusFirstActionRef}
            type="button"
            className="v2-workspace-status-row"
            onClick={() => { clearEditorSelection(); setLeftPanelTab("waypoints"); setStatusOpen(false); }}
          >
            <span>{t("shell.navigationLabel")}</span>
            <strong>{navigationStatusText}</strong>
          </button>
          <button
            type="button"
            className={`v2-workspace-status-row v2-workspace-status-row--${checklist?.valid && !checklist?.stale ? "success" : "warning"}`}
            onClick={() => { onOpenReadiness(); setStatusOpen(false); }}
          >
            <span>{t("shell.publishLabel")}</span>
            <strong>{publishStatusText}</strong>
          </button>
          <div className={`v2-workspace-status-row v2-workspace-status-row--${sceneHealth?.level || "normal"}`} title={t("shell.sceneHealthTitle")}>
            <span>{t("shell.sceneLabel")}</span>
            <strong>{sceneStatusText}</strong>
          </div>
        </div>
      )}
    </header>
  );
}
