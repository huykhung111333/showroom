import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  approveProductReview,
  approveShowroomReview,
  cancelProductReview,
  cancelShowroomReview,
  listPublishReviews,
  overrideProductReview,
  overrideShowroomReview,
  rejectProductReview,
  rejectShowroomReview,
} from "./adminApi";

const STATUS_OPTIONS = ["SUBMITTED", "STALE", "REJECTED", "CANCELED", "PUBLISHED"];
const TARGET_TYPE_OPTIONS = ["PRODUCT", "SHOWROOM"];

// approve/reject/cancel only ever succeed while a review is SUBMITTED (the
// backend 409s otherwise); override bypasses that and works for anything
// short of PUBLISHED/CANCELED — see docs/10_PUBLISH_APPROVAL_SPEC.md Workflow.
const REVIEW_ACTIONS = {
  PRODUCT: { approve: approveProductReview, reject: rejectProductReview, cancel: cancelProductReview, override: overrideProductReview },
  SHOWROOM: { approve: approveShowroomReview, reject: rejectShowroomReview, cancel: cancelShowroomReview, override: overrideShowroomReview },
};

export function PublishReviewsPage({ adminApiKey, me }) {
  const { t } = useTranslation("admin");
  const [items, setItems] = useState([]);
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [statusFilter, setStatusFilter] = useState("SUBMITTED");
  const [targetTypeFilter, setTargetTypeFilter] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const refresh = useCallback(() => setReloadKey((k) => k + 1), []);
  const loading = !loaded;
  const canOverride = (me?.permissions ?? []).includes("system.publish.override");

  useEffect(() => {
    let active = true;
    listPublishReviews(adminApiKey, {
      status: statusFilter,
      targetType: targetTypeFilter,
      limit: 100,
    })
      .then((res) => { if (active) { setItems(res.items ?? []); setError(null); } })
      .catch((err) => { if (active) setError(err.message ?? "Failed to load"); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [adminApiKey, statusFilter, targetTypeFilter, reloadKey]);

  function handleReject(review) {
    const comment = window.prompt(t("publishReviews.rejectCommentPrompt"));
    if (comment === null) return; // user canceled the dialog — abort, don't reject
    act(review, "reject", comment.trim() || undefined);
  }

  async function act(review, action, comment) {
    setBusyId(review.id);
    setError(null);
    try {
      const fn = REVIEW_ACTIONS[review.targetType][action];
      if (action === "reject") await fn(review.targetId, review.id, comment, adminApiKey);
      else await fn(review.targetId, review.id, adminApiKey);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="admin-page">
      <h1>{t("publishReviews.title")}</h1>
      {error && <p className="admin-error" role="alert">{error}</p>}

      <div className="admin-inline-form">
        <label>
          {t("publishReviews.statusLabel")}
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">{t("publishReviews.allStatuses")}</option>
            {STATUS_OPTIONS.map((status) => (
              <option key={status} value={status}>{status}</option>
            ))}
          </select>
        </label>
        <label>
          {t("publishReviews.targetTypeLabel")}
          <select value={targetTypeFilter} onChange={(e) => setTargetTypeFilter(e.target.value)}>
            <option value="">{t("publishReviews.allTargets")}</option>
            {TARGET_TYPE_OPTIONS.map((type) => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>
        </label>
      </div>

      {loading ? (
        <p className="admin-muted">{t("routeLoading.default")}</p>
      ) : (
        <table className="admin-table">
          <thead>
            <tr>
              <th>{t("publishReviews.targetTypeLabel")}</th>
              <th>{t("publishReviews.targetIdLabel")}</th>
              <th>{t("publishReviews.statusLabel")}</th>
              <th>{t("publishReviews.submittedAtLabel")}</th>
              <th aria-label={t("accounts.actions")} />
            </tr>
          </thead>
          <tbody>
            {items.map((review) => (
              <tr key={review.id}>
                <td>{review.targetType}</td>
                <td>{review.targetId}</td>
                <td>{review.status}</td>
                <td>{new Date(review.createdAt).toLocaleString()}</td>
                <td>
                  {review.status === "SUBMITTED" && (
                    <>
                      <button type="button" onClick={() => act(review, "approve")} disabled={busyId === review.id}>
                        {t("publishReviews.approve")}
                      </button>
                      <button type="button" onClick={() => handleReject(review)} disabled={busyId === review.id}>
                        {t("publishReviews.reject")}
                      </button>
                      <button type="button" onClick={() => act(review, "cancel")} disabled={busyId === review.id}>
                        {t("publishReviews.cancel")}
                      </button>
                    </>
                  )}
                  {/* approve/reject/cancel only succeed while SUBMITTED (backend 409s otherwise);
                      override is the only action that still works for STALE/REJECTED. */}
                  {canOverride && ["SUBMITTED", "STALE", "REJECTED"].includes(review.status) && (
                    <button type="button" onClick={() => act(review, "override")} disabled={busyId === review.id}>
                      {t("publishReviews.override")}
                    </button>
                  )}
                  {!canOverride && review.status === "STALE" && (
                    <span className="admin-muted">{t("publishReviews.staleNote")}</span>
                  )}
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td colSpan={5} className="admin-muted">{t("publishReviews.empty")}</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </section>
  );
}
