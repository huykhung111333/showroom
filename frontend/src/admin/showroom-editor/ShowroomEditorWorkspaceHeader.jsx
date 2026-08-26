import { AdminError } from "../AdminCommon";
import { CreateProductDialog } from "./CreateProductDialog";
import { EditorDialogs } from "./EditorDialogs";
import { EditorTopbar } from "./EditorTopbar";
import { PromotionBanner } from "./PromotionBanner";

/** DOM-only workspace header boundary. Session and canvas controllers stay in
 * the page; this component only composes their existing UI contracts. */
export function ShowroomEditorWorkspaceHeader({
  adminApiKey,
  autosaveStatus,
  back,
  checklist,
  clearEditorSelection,
  config,
  confirmLeave,
  confirmUnpublish,
  conflict,
  conflictBusy,
  createProductDraft,
  directPublishAllowed,
  discardAndUnpublish,
  enterVisitorPreview,
  exitVisitorPreview,
  handleLeftPanelTabChange,
  handleRetryPromotion,
  isDirty,
  keepMyChanges,
  navigationStatusText,
  onNavigate,
  onSessionExpired,
  openPublishReadiness,
  pendingWork,
  previewUrl,
  productCreateContext,
  promotionState,
  publish,
  publishStatusText,
  publishing,
  generatedPreviewBusy,
  requestGeneratedPreview,
  reloadLatestDraft,
  reviews,
  saveAndUnpublish,
  saveDraft,
  saveError,
  sceneHealth,
  sceneStatusText,
  setConfirmLeave,
  setConfirmUnpublish,
  setProductCreateContext,
  setPromotionState,
  setSaveError,
  setSessionExpired,
  sessionExpired,
  showroomMeta,
  submitForReview,
  submitForReviewAllowed,
  t,
  unpublishBusy,
  visitorPreviewActive,
}) {
  return <>
    <EditorDialogs
      confirmLeave={confirmLeave}
      onCancelLeave={() => setConfirmLeave(false)}
      onNavigate={onNavigate}
      conflict={conflict}
      conflictBusy={conflictBusy}
      reloadLatestDraft={reloadLatestDraft}
      keepMyChanges={keepMyChanges}
      confirmUnpublish={confirmUnpublish}
      onCancelUnpublish={() => setConfirmUnpublish(false)}
      onDiscardAndUnpublish={discardAndUnpublish}
      onSaveAndUnpublish={saveAndUnpublish}
      pendingWork={pendingWork}
      unpublishBusy={unpublishBusy}
      sessionExpired={sessionExpired}
      onSessionExpired={onSessionExpired}
      onCancelSessionExpired={() => setSessionExpired(false)}
      t={t}
    />
    {productCreateContext && (
      <CreateProductDialog
        assetId={productCreateContext.assetId}
        initialName={productCreateContext.initialName}
        onClose={() => setProductCreateContext(null)}
        onCreate={({ assetId, name }) => createProductDraft(name, adminApiKey, { modelAssetId: assetId })}
      />
    )}
    <EditorTopbar
      back={back}
      autosaveStatus={autosaveStatus}
      isDirty={isDirty}
      config={config}
      navigationStatusText={navigationStatusText}
      publishStatusText={publishStatusText}
      sceneStatusText={sceneStatusText}
      checklist={checklist}
      sceneHealth={sceneHealth}
      clearEditorSelection={clearEditorSelection}
      onOpenReadiness={openPublishReadiness}
      setLeftPanelTab={handleLeftPanelTabChange}
      previewUrl={previewUrl}
      visitorPreviewActive={visitorPreviewActive}
      onToggleVisitorPreview={visitorPreviewActive ? exitVisitorPreview : enterVisitorPreview}
      saveDraft={saveDraft}
      showroomMeta={showroomMeta}
      setConfirmUnpublish={setConfirmUnpublish}
      publishing={publishing}
      submitForReviewAllowed={submitForReviewAllowed}
      reviews={reviews}
      submitForReview={submitForReview}
      directPublishAllowed={directPublishAllowed}
      publish={publish}
      generatedPreviewBusy={generatedPreviewBusy}
      requestGeneratedPreview={requestGeneratedPreview}
      t={t}
    />
    {saveError && (
      <div className="v2-save-error" role="alert">
        <AdminError error={saveError} />
        <button type="button" className="v2-save-error-dismiss" onClick={() => setSaveError(null)} aria-label={t("shell.dismissError")}>x</button>
      </div>
    )}
    <PromotionBanner promotionState={promotionState} onRetry={handleRetryPromotion} onDismiss={() => setPromotionState(null)} t={t} />
  </>;
}
