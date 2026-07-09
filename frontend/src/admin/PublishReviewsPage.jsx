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
import { AdminError, ConfirmDialog, Pagination, StatusBadge, usePagination, useToast } from "./AdminCommon";

const STATUS_OPTIONS = ["SUBMITTED", "STALE", "REJECTED", "CANCELED", "PUBLISHED"];
const TARGET_TYPE_OPTIONS = ["PRODUCT", "SHOWROOM"];
const PAGE_SIZE = 20;

// approve/reject/cancel only ever succeed while a review is SUBMITTED (the
// backend 409s otherwise); override bypasses that and works for anything
// short of PUBLISHED/CANCELED — see docs/10_PUBLISH_APPROVAL_SPEC.md Workflow.
const REVIEW_ACTIONS = {
  PRODUCT: { approve: approveProductReview, reject: rejectProductReview, cancel: cancelProductReview, override: overrideProductReview },
  SHOWROOM: { approve: approveShowroomReview, reject: rejectShowroomReview, cancel: cancelShowroomReview, override: overrideShowroomReview },
};

export function PublishReviewsPage({ adminApiKey, me }) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [statusFilter, setStatusFilter] = useState("SUBMITTED");
  const [targetTypeFilter, setTargetTypeFilter] = useState("");
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectComment, setRejectComment] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const refresh = useCallback(() => setReloadKey((k) => k + 1), []);
  const loading = !loaded;
  const canOverride = (me?.permissions ?? []).includes("system.publish.override");
  const { page, pageCount, pageItems, goTo } = usePagination(items, PAGE_SIZE);

  useEffect(() => {
    let active = true;
    listPublishReviews(adminApiKey, {
      status: statusFilter,
      targetType: targetTypeFilter,
      limit: 100,
    })
      .then((res) => { if (active) { setItems(res.items ?? []); setError(null); } })
      .catch((err) => { if (active) setError(err); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [adminApiKey, statusFilter, targetTypeFilter, reloadKey]);

  function openReject(review) {
    setRejectComment("");
    setRejectTarget(review);
  }

  async function confirmReject() {
    const target = rejectTarget;
    setRejectTarget(null);
    await act(target, "reject", rejectComment.trim() || undefined);
  }

  async function act(review, action, comment) {
    setBusyId(review.id);
    setError(null);
    try {
      const fn = REVIEW_ACTIONS[review.targetType][action];
      if (action === "reject") await fn(review.targetId, review.id, comment, adminApiKey);
      else await fn(review.targetId, review.id, adminApiKey);
      toast?.(t(`publishReviews.${action}Toast`));
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="admin-card admin-assets-card admin-publish-reviews-card">
      <h1>{t("publishReviews.title")}</h1>
      {error && <AdminError error={error} />}

      {rejectTarget && (
        <ConfirmDialog
          title={t("publishReviews.rejectDialogTitle")}
          confirmLabel={t("publishReviews.rejectConfirm")}
          confirmVariant="danger"
          onConfirm={confirmReject}
          onCancel={() => setRejectTarget(null)}
        >
          <label>
            <span>{t("publishReviews.rejectCommentPrompt")}</span>
            <textarea
              rows={3}
              value={rejectComment}
              onChange={(e) => setRejectComment(e.target.value)}
              autoFocus
            />
          </label>
        </ConfirmDialog>
      )}

      <section className="admin-assets-filters" aria-label={t("publishReviews.filtersAriaLabel")}>
        <div className="admin-assets-filters__grid">
          <label className="admin-assets-filter-field">
            <span>{t("publishReviews.statusLabel")}</span>
            <select className="admin-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">{t("publishReviews.allStatuses")}</option>
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>
          <label className="admin-assets-filter-field">
            <span>{t("publishReviews.targetTypeLabel")}</span>
            <select className="admin-select" value={targetTypeFilter} onChange={(e) => setTargetTypeFilter(e.target.value)}>
              <option value="">{t("publishReviews.allTargets")}</option>
              {TARGET_TYPE_OPTIONS.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {loading ? (
        <p className="admin-muted">{t("routeLoading.default")}</p>
      ) : (
        <>
          <div className="admin-table-wrapper">
            <table className="admin-table admin-assets-table">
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
                {pageItems.map((review) => (
                  <tr key={review.id}>
                    <td>{review.targetType}</td>
                    <td>{review.targetId}</td>
                    <td><StatusBadge status={review.status} /></td>
                    <td>{new Date(review.createdAt).toLocaleString()}</td>
                    <td className="admin-row-actions">
                      {review.status === "SUBMITTED" && (
                        <>
                          <button type="button" className="admin-assets-button admin-assets-button--primary" onClick={() => act(review, "approve")} disabled={busyId === review.id}>
                            {t("publishReviews.approve")}
                          </button>
                          <button type="button" className="admin-assets-button admin-assets-button--danger" onClick={() => openReject(review)} disabled={busyId === review.id}>
                            {t("publishReviews.reject")}
                          </button>
                          <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => act(review, "cancel")} disabled={busyId === review.id}>
                            {t("publishReviews.cancel")}
                          </button>
                        </>
                      )}
                      {/* approve/reject/cancel only succeed while SUBMITTED (backend 409s otherwise);
                          override is the only action that still works for STALE/REJECTED. */}
                      {canOverride && ["SUBMITTED", "STALE", "REJECTED"].includes(review.status) && (
                        <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => act(review, "override")} disabled={busyId === review.id}>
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
          </div>
          {items.length > 0 && (
            <Pagination page={page} pageCount={pageCount} total={items.length} pageSize={PAGE_SIZE} goTo={goTo} />
          )}
        </>
      )}
    </section>
  );
}
