import { ArrowLeft, Eye, EyeOff, Save, Send } from "lucide-react";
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
  t,
}) {
  const [statusOpen, setStatusOpen] = useState(false);
  const sceneHeadingRef = useRef(null);
  useEffect(() => {
    if (!statusOpen) return;
    sceneHeadingRef.current?.focus();
  }, [statusOpen]);
  const openSceneStatus = () => {
    setStatusOpen(true);
  };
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
        <div className="v2-workspace-status" aria-label={t("shell.workspaceStatus")}>
          <button
            type="button"
            className="v2-workspace-chip"
            aria-label={`${navigationStatusText}. ${t("shell.openVisitorMovementSettings")}`}
            onClick={() => {
              clearEditorSelection();
              setLeftPanelTab("waypoints");
            }}
          >
            {navigationStatusText}
          </button>
          <button
            type="button"
            className={`v2-workspace-chip v2-workspace-chip--${checklist?.valid && !checklist?.stale ? "success" : "warning"}`}
            aria-label={`${publishStatusText}. ${t("shell.openPublishReadiness")}`}
            title={checklist?.valid ? t("shell.publishReadyTitle") : t("shell.publishNotReadyTitle")}
            onClick={onOpenReadiness}
          >
            {publishStatusText}
          </button>
          <button
            type="button"
            className={`v2-workspace-chip v2-workspace-chip--${sceneHealth.level}`}
            aria-label={`${sceneStatusText}. ${t("shell.openPerformanceStatus")}`}
            title={t("shell.sceneHealthTitle")}
            onClick={openSceneStatus}
          >
            {sceneStatusText}
          </button>
        </div>
        <button type="button" className="v2-toolbar-btn v2-workspace-overflow" onClick={() => setStatusOpen((open) => !open)} aria-expanded={statusOpen}>
          {t("shell.workspaceStatus")}
        </button>
        <button type="button" className={`v2-toolbar-btn${visitorPreviewActive ? " v2-toolbar-btn--primary" : ""}`} aria-pressed={visitorPreviewActive} onClick={onToggleVisitorPreview} title={t(visitorPreviewActive ? "shell.exitVisitorPreviewTitle" : "shell.visitorPreviewTitle")}>
          <Eye size={15} /> {t(visitorPreviewActive ? "shell.exitVisitorPreview" : "shell.visitorPreview")}
        </button>
        <a className="v2-toolbar-btn" href={previewUrl()} target="_blank" rel="noreferrer" title={t("shell.previewTitle")}>{t("shell.preview")}</a>
        <button type="button" className="v2-toolbar-btn" onClick={() => saveDraft(true)} disabled={autosaveStatus === "saving" || publishing} title={t("shell.saveTitle")}>
          <Save size={15} /> {t("shell.save")}
        </button>
        {["PUBLISHED", "UNLISTED"].includes(showroomMeta?.status) && (
          <button type="button" className="v2-toolbar-btn" onClick={() => setConfirmUnpublish(true)} disabled={publishing} title={t("shell.unpublishTitleAction")}>
            <EyeOff size={15} /> {t("shell.unpublish")}
          </button>
        )}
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
                <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={submitForReview} disabled={publishing || autosaveStatus === "saving"} title={t("shell.publishTitleAction")}>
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
            <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={publish} disabled={publishing || autosaveStatus === "saving"} title={t("shell.publishTitleAction")}>
              <Send size={15} /> {publishing ? t("shell.publishingEllipsis") : t(publishActionLabelKey(showroomMeta?.status))}
            </button>
          )
        )}
      </div>
      {statusOpen && (
        <div className="v2-workspace-status-popover" role="dialog" aria-label={t("shell.workspaceStatus")}>
          <button type="button" className="v2-workspace-chip" onClick={() => { clearEditorSelection(); setLeftPanelTab("waypoints"); setStatusOpen(false); }}>{navigationStatusText}</button>
          <button type="button" className="v2-workspace-chip" onClick={() => { onOpenReadiness(); setStatusOpen(false); }}>{publishStatusText}</button>
          <section>
            <h2 ref={sceneHeadingRef} tabIndex={-1}>{t("shell.performanceStatus")}</h2>
            <p>{sceneStatusText}</p>
            <p>{t("shell.sceneHealthTitle")}</p>
          </section>
          <button type="button" className="v2-toolbar-btn" onClick={() => setStatusOpen(false)}>{t("shell.close")}</button>
        </div>
      )}
    </header>
  );
}
