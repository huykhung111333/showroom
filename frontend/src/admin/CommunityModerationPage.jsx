import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { loadCommunityModerationPage, moderateCommunityContent } from "./adminApi.js";
import { AdminError, CompactPager, StatusBadge } from "./AdminCommon.jsx";
import { DataTable } from "./primitives/DataTable.jsx";

const PAGE_SIZE = 20;
const STATUSES = ["PUBLISHED", "HIDDEN", "REMOVED"];
const REASONS = ["SPAM", "ABUSE", "HATE", "HARASSMENT", "PRIVACY", "ILLEGAL", "OTHER"];

export function CommunityModerationPage({ adminApiKey }) {
  const { t } = useTranslation("admin");
  const [collection, setCollection] = useState("reviews");
  const [status, setStatus] = useState("");
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState({ status: "loading", data: [], total: 0, error: null });
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) setState((current) => ({ ...current, status: "loading", error: null }));
    });
    loadCommunityModerationPage(collection, adminApiKey, { status, limit: PAGE_SIZE, offset, signal: controller.signal })
      .then((page) => setState({ status: "ready", data: page.data, total: page.total, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState((current) => ({ ...current, status: "error", error }));
      });
    return () => controller.abort();
  }, [adminApiKey, collection, offset, status]);

  async function moderate(item, nextStatus, reason) {
    setBusyId(item.id);
    try {
      const updated = await moderateCommunityContent(collection, item.id, { status: nextStatus, reason }, adminApiKey);
      setState((current) => ({ ...current, data: current.data.map((row) => row.id === item.id ? { ...row, ...updated } : row) }));
    } catch (error) {
      setState((current) => ({ ...current, error }));
    } finally {
      setBusyId(null);
    }
  }

  const rangeStart = state.total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + state.data.length, state.total);
  return (
    <section className="admin-list-page admin-community-page">
      {state.error && <AdminError error={state.error} onDismiss={() => setState((current) => ({ ...current, error: null }))} />}
      <div className="admin-assets-topbar">
        <label className="admin-assets-toolbar__status"><span>{t("community.collection")}</span><select className="admin-select" value={collection} onChange={(event) => { setCollection(event.target.value); setOffset(0); }}><option value="reviews">{t("community.reviews")}</option><option value="comments">{t("community.comments")}</option></select></label>
        <div className="admin-assets-toolbar__summary"><span>{t("pagination.rangeOfTotal", { ns: "common", start: rangeStart, end: rangeEnd, total: state.total })}</span></div>
        <CompactPager hasPrev={offset > 0} hasNext={offset + PAGE_SIZE < state.total} disabled={state.status === "loading"} onPrev={() => setOffset((value) => Math.max(0, value - PAGE_SIZE))} onNext={() => setOffset((value) => value + PAGE_SIZE)} />
      </div>
      <label className="admin-assets-toolbar__status"><span>{t("community.status")}</span><select className="admin-select" value={status} onChange={(event) => { setStatus(event.target.value); setOffset(0); }}><option value="">{t("community.allStatuses")}</option>{[...STATUSES, "DELETED_BY_AUTHOR"].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      {state.status === "loading" && <p className="admin-muted">{t("routeLoading.default")}</p>}
      {state.status === "ready" && state.data.length === 0 && <p className="admin-muted">{t("community.empty")}</p>}
      {state.status === "ready" && state.data.length > 0 && <DataTable tableClassName="admin-assets-table"><thead><tr><th>{t("community.author")}</th><th>{t("community.content")}</th><th>{t("community.status")}</th><th>{t("community.moderate")}</th></tr></thead><tbody>{state.data.map((item) => <CommunityRow busy={busyId === item.id} item={item} key={item.id} onModerate={moderate} t={t} />)}</tbody></DataTable>}
    </section>
  );
}

function CommunityRow({ busy, item, onModerate, t }) {
  const [status, setStatus] = useState(item.status === "DELETED_BY_AUTHOR" ? "HIDDEN" : item.status);
  const [reason, setReason] = useState(item.moderationReason ?? "SPAM");
  return <tr className="admin-assets-row"><td>{item.author?.displayName ?? "—"}</td><td><strong>{item.rating ? t("community.ratingValue", { value: item.rating }) : t("community.comment")}</strong><p className="admin-community-body">{item.body}</p></td><td><StatusBadge status={item.status} /></td><td><div className="admin-community-actions"><select className="admin-select" disabled={busy || item.status === "DELETED_BY_AUTHOR"} value={status} onChange={(event) => setStatus(event.target.value)}>{STATUSES.map((value) => <option key={value} value={value}>{value}</option>)}</select><select className="admin-select" disabled={busy || item.status === "DELETED_BY_AUTHOR"} value={reason} onChange={(event) => setReason(event.target.value)}>{REASONS.map((value) => <option key={value} value={value}>{t(`community.reasons.${value}`)}</option>)}</select><button className="admin-assets-button" disabled={busy || item.status === "DELETED_BY_AUTHOR"} onClick={() => onModerate(item, status, reason)} type="button">{t("community.apply")}</button></div></td></tr>;
}
