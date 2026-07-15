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
import { buildListUrl, parseListParams } from "./adminListUrlParams.js";
import { AdminError, ConfirmDialog, Pagination, StatusBadge, useToast } from "./AdminCommon";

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

export function PublishReviewsPage({ adminApiKey, me, search, onNavigate }) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(null);
  const [loadedKey, setLoadedKey] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectComment, setRejectComment] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const refresh = useCallback(() => setReloadKey((k) => k + 1), []);
  const loading = loadedKey !== search;
  const canOverride = (me?.permissions ?? []).includes("system.publish.override");

  // Absent "status" defaults to SUBMITTED (the actionable queue), which is a
  // different state from the user explicitly picking "All statuses" — so "all"
  // needs its own sentinel rather than reusing "absent from the URL".
  const { status: statusFilter, targetType: targetTypeFilter, offset } = parseListParams(search, { statusDefault: "SUBMITTED" });
  const page = Math.floor(offset / PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function navigateWith(updates) {
    onNavigate(buildListUrl("/admin/publish-reviews", search, updates));
  }

  useEffect(() => {
    const controller = new AbortController();
    listPublishReviews(adminApiKey, {
      ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
      targetType: targetTypeFilter,
      limit: PAGE_SIZE,
      offset,
      signal: controller.signal,
    })
      .then((res) => {
        setItems(res.items ?? []);
        setTotal(res.pagination?.total ?? 0);
        setLoadedKey(search);
        setError(null);
      })
      .catch((err) => {
        if (err.name !== "AbortError") { setError(err); setLoadedKey(search); }
      });
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- statusFilter/targetTypeFilter/offset are derived from search; search dep is authoritative
  }, [adminApiKey, search, reloadKey]);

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
      <h2>{t("publishReviews.title")}</h2>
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
            <select className="admin-select" value={statusFilter} onChange={(e) => navigateWith({ status: e.target.value })}>
              <option value="ALL">{t("publishReviews.allStatuses")}</option>
              {STATUS_OPTIONS.map((status) => (
                <option key={status} value={status}>{status}</option>
              ))}
            </select>
          </label>
          <label className="admin-assets-filter-field">
            <span>{t("publishReviews.targetTypeLabel")}</span>
            <select className="admin-select" value={targetTypeFilter} onChange={(e) => navigateWith({ targetType: e.target.value })}>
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
                {items.map((review) => (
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
          {total > 0 && (
            <Pagination page={page} pageCount={pageCount} total={total} pageSize={PAGE_SIZE} goTo={(p) => navigateWith({ offset: p > 0 ? String(p * PAGE_SIZE) : "" })} />
          )}
        </>
      )}
    </section>
  );
}
