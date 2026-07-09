import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Send } from "lucide-react";
import { useToast } from "../AdminCommon";
import { listProductReviews, publishProductEditor, submitProductReview, validateProductEditor } from "../adminApi";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { canPublishDirect, canSubmitForReview, findActiveReview, findLastResolvedReview } from "./publishReviewLogic";

export function PublishButton({ adminApiKey, onPublished, me }) {
  const { t } = useTranslation("editor");
  const toast = useToast();
  const productId = useProductEditorStore((s) => s.productId);
  const checklist = useProductEditorStore((s) => s.checklist);
  const setChecklist = useProductEditorStore((s) => s.setChecklist);
  const setChecklistValidating = useProductEditorStore((s) => s.setChecklistValidating);
  const isDirty = useProductEditorStore((s) => s.isDirty);
  const triggerSave = useProductEditorStore((s) => s._triggerImmediateSave);
  const [phase, setPhase] = useState("idle");
  const [error, setError] = useState(null);
  const [successMessage, setSuccessMessage] = useState(null);
  const successTimerRef = useRef(null);

  const canPublish = checklist?.valid === true;
  const canAttemptPublish = canPublish || isDirty;
  const blockingErrors = checklist?.errors ?? [];
  const publishing = phase === "saving" || phase === "checking" || phase === "publishing";

  const permissions = me?.permissions;
  const directPublishAllowed = canPublishDirect(permissions);
  const submitForReviewAllowed = !directPublishAllowed && canSubmitForReview(permissions);
  const [reviews, setReviews] = useState([]);

  useEffect(() => {
    return () => clearTimeout(successTimerRef.current);
  }, []);

  useEffect(() => {
    if (!productId || !submitForReviewAllowed) return undefined;
    let active = true;
    listProductReviews(productId, adminApiKey)
      .then((list) => { if (active) setReviews(Array.isArray(list) ? list : []); })
      .catch(() => {});
    return () => { active = false; };
  }, [productId, adminApiKey, submitForReviewAllowed]);

  const activeReview = submitForReviewAllowed ? findActiveReview(reviews) : null;
  const lastResolvedReview = submitForReviewAllowed && !activeReview ? findLastResolvedReview(reviews) : null;

  async function handleSubmitForReview() {
    if (publishing) return;
    setPhase(isDirty ? "saving" : "checking");
    setError(null);
    try {
      if (isDirty) {
        const saveResult = await triggerSave();
        if (!saveResult?.ok) {
          setError(t("publishButton.saveFailed"));
          return;
        }
      }
      setPhase("checking");
      setChecklistValidating(true);
      const freshChecklist = await validateProductEditor(productId, adminApiKey);
      setChecklist(freshChecklist);
      if (!freshChecklist.valid) {
        setError((freshChecklist.errors ?? []).map((e) => e.message).join("; "));
        return;
      }
      setPhase("publishing");
      const review = await submitProductReview(productId, undefined, adminApiKey);
      setReviews((prev) => [...prev, review]);
      toast?.(t("publishButton.reviewSubmitted"));
    } catch (err) {
      setError(err.message);
    } finally {
      setChecklistValidating(false);
      setPhase("idle");
    }
  }

  if (!directPublishAllowed && !submitForReviewAllowed) {
    return null;
  }

  if (submitForReviewAllowed) {
    return (
      <div className="pe-publish-btn-wrap">
        {activeReview ? (
          <span className={`pe-workspace-chip pe-workspace-chip--${activeReview.status === "STALE" ? "warning" : "success"}`} role="status">
            {activeReview.status === "STALE" ? t("publishButton.reviewStale") : t("publishButton.reviewPending")}
          </span>
        ) : (
          <button
            type="button"
            className="pe-publish-btn"
            disabled={!canAttemptPublish || publishing}
            title={blockingErrors.length > 0 ? blockingErrors.map((e) => e.message).join(" - ") : undefined}
            onClick={handleSubmitForReview}
          >
            <Send size={14} />
            {publishing ? t("publishButton.submitting") : t("publishButton.submitForReview")}
          </button>
        )}
        {lastResolvedReview?.status === "REJECTED" && (
          <p className="pe-publish-error" role="alert">
            {t("publishButton.reviewRejected")}
            {lastResolvedReview.reviewComment ? `: ${lastResolvedReview.reviewComment}` : ""}
          </p>
        )}
        {error && <p className="pe-publish-error" role="alert">{error}</p>}
      </div>
    );
  }

  async function handlePublish() {
    if (publishing) return;
    clearTimeout(successTimerRef.current);
    setPhase(isDirty ? "saving" : "checking");
    setError(null);
    setSuccessMessage(null);
    try {
      if (isDirty) {
        const saveResult = await triggerSave();
        if (!saveResult?.ok) {
          setError(t("publishButton.saveFailed"));
          return;
        }
      }
      setPhase("checking");
      setChecklistValidating(true);
      const freshChecklist = await validateProductEditor(productId, adminApiKey);
      setChecklist(freshChecklist);
      if (!freshChecklist.valid) {
        setError((freshChecklist.errors ?? []).map((e) => e.message).join("; "));
        return;
      }
      setPhase("publishing");
      const body = await publishProductEditor(productId, adminApiKey);
      await onPublished?.(body);
      setPhase("published");
      setSuccessMessage(t("publishButton.publishedSuccessfully"));
      toast?.(t("publishButton.productPublished"));
      successTimerRef.current = setTimeout(() => {
        setPhase("idle");
        setSuccessMessage(null);
      }, 3500);
    } catch (err) {
      const validationErrors = err.details?.validationErrors;
      if (validationErrors) {
        setError(validationErrors.map((e) => e.message).join("; "));
        setChecklist({ valid: false, errors: validationErrors, warnings: checklist?.warnings ?? [] });
      } else {
        setError(err.message);
      }
      setPhase("idle");
    } finally {
      setChecklistValidating(false);
      if (phase !== "published") {
        setPhase((currentPhase) => currentPhase === "published" ? currentPhase : "idle");
      }
    }
  }

  const tooltipText = !canPublish && blockingErrors.length > 0
    ? blockingErrors.map((e) => e.message).join(" - ")
    : undefined;

  return (
    <div className="pe-publish-btn-wrap">
      <button
        type="button"
        className={`pe-publish-btn${phase === "published" ? " pe-publish-btn--success" : ""}`}
        disabled={!canAttemptPublish || publishing}
        title={tooltipText}
        onClick={handlePublish}
      >
        {phase === "published" ? <CheckCircle2 size={14} /> : <Send size={14} />}
        {getPublishLabel(t, phase)}
      </button>
      {successMessage && <p className="pe-publish-success" role="status">{successMessage}</p>}
      {error && <p className="pe-publish-error" role="alert">{error}</p>}
    </div>
  );
}

function getPublishLabel(t, phase) {
  if (phase === "saving") return t("publishButton.saving");
  if (phase === "checking") return t("publishButton.checking");
  if (phase === "publishing") return t("publishButton.publishing");
  if (phase === "published") return t("publishButton.published");
  return t("publishButton.publish");
}
