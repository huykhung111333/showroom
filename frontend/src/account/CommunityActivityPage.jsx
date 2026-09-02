import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { ConfirmDialog } from "./PersonalLibraryPage.jsx";
import { communityApi } from "./communityApi.js";

const PAGE_SIZE = 12;

export function CommunityActivityPage({ api = communityApi, onSessionExpired }) {
  const { t, i18n } = useTranslation("account");
  const [kind, setKind] = useState("reviews");
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState({ status: "loading", data: [], pagination: null, error: null });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [notice, setNotice] = useState("");
  const headingRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) setState((current) => ({ ...current, status: "loading", error: null }));
    });
    api.list(kind, { limit: PAGE_SIZE, offset, signal: controller.signal })
      .then((payload) => setState({ status: "ready", data: payload.data, pagination: payload, error: null }))
      .catch((error) => {
        if (error.name === "AbortError") return;
        if (error.status === 401) onSessionExpired?.();
        setState((current) => ({ ...current, status: "error", error }));
      });
    return () => controller.abort();
  }, [api, kind, offset, onSessionExpired]);

  async function saveEdit(event) {
    event.preventDefault();
    if (!editing) return;
    setNotice("");
    try {
      const updated = await api.update(kind, editing.id, editing.body);
      setState((current) => ({ ...current, data: current.data.map((item) => item.id === editing.id ? { ...item, ...updated } : item) }));
      setEditing(null);
      setNotice(t("community.updated"));
      headingRef.current?.focus();
    } catch (error) {
      if (error.status === 401) onSessionExpired?.();
      setNotice(t("community.errors.update"));
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setNotice("");
    try {
      await api.remove(kind, deleting.id);
      setState((current) => ({
        ...current,
        data: current.data.filter((item) => item.id !== deleting.id),
        pagination: { ...current.pagination, total: Math.max(0, (current.pagination?.total ?? 0) - 1) },
      }));
      setDeleting(null);
      setNotice(t("community.deleted"));
      headingRef.current?.focus();
    } catch (error) {
      if (error.status === 401) onSessionExpired?.();
      setDeleting(null);
      setNotice(t("community.errors.delete"));
    }
  }

  const total = state.pagination?.total ?? 0;
  return (
    <section className="account-profile account-community" aria-labelledby="community-title">
      <header>
        <p className="account-eyebrow">{t("community.eyebrow")}</p>
        <h1 id="community-title" ref={headingRef} tabIndex="-1">{t("community.title")}</h1>
        <p>{t("community.description")}</p>
      </header>
      <div className="account-library-toolbar">
        <label className="account-field" htmlFor="community-kind">
          <span>{t("community.type")}</span>
          <select id="community-kind" value={kind} onChange={(event) => { setKind(event.target.value); setOffset(0); setEditing(null); }}>
            <option value="reviews">{t("community.reviews")}</option>
            <option value="comments">{t("community.comments")}</option>
          </select>
        </label>
      </div>
      {notice && <p className="account-library-notice" role="status">{notice}</p>}
      {state.status === "loading" && <p role="status">{t("community.loading")}</p>}
      {state.status === "error" && <p className="account-form-error" role="alert">{t("community.errors.load")}</p>}
      {state.status === "ready" && state.data.length === 0 && <p className="account-library-empty">{t("community.empty")}</p>}
      {state.status === "ready" && state.data.length > 0 && (
        <ul className="account-library-list">
          {state.data.map((item) => <CommunityItem key={item.id} item={item} editing={editing} kind={kind} locale={i18n.language} onCancel={() => setEditing(null)} onDelete={setDeleting} onEdit={setEditing} onSave={saveEdit} t={t} />)}
        </ul>
      )}
      {state.status === "ready" && total > PAGE_SIZE && <nav className="account-library-pagination" aria-label={t("community.pagination")}><Button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>{t("community.previous")}</Button><span>{t("community.pageStatus", { from: offset + 1, to: Math.min(offset + PAGE_SIZE, total), total })}</span><Button disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}>{t("community.next")}</Button></nav>}
      <a className="account-library-back" href="/account">{t("signedIn.back")}</a>
      {deleting && <ConfirmDialog title={t("community.deleteTitle")} description={t("community.deleteDescription")} confirmLabel={t("community.delete")} cancelLabel={t("security.cancel")} onCancel={() => setDeleting(null)} onConfirm={confirmDelete} />}
    </section>
  );
}

function CommunityItem({ item, editing, kind, locale, onCancel, onDelete, onEdit, onSave, t }) {
  const isEditing = editing?.id === item.id;
  return <li className="account-library-item account-community-item"><div><span className="account-library-type">{t(kind === "reviews" ? "community.review" : "community.comment")}</span>{kind === "reviews" && <strong>{t("community.rating", { value: item.rating })}</strong>}<p>{item.body}</p><small>{t("community.updatedAt", { value: formatDate(item.updatedAt, locale) })}</small><small>{t(`community.status.${item.status}`)}</small>{item.moderationReason && <small>{t("community.reason", { value: t(`community.reasons.${item.moderationReason}`) })}</small>}</div><div className="account-community-actions">{isEditing ? <form onSubmit={onSave}><label className="account-field"><span>{t("community.editLabel")}</span><textarea value={editing.body} maxLength="2000" onChange={(event) => onEdit({ ...editing, body: event.target.value })} /></label><div><Button size="sm" type="button" onClick={onCancel}>{t("community.cancel")}</Button><Button size="sm" type="submit">{t("community.save")}</Button></div></form> : <><Button size="sm" onClick={() => onEdit({ id: item.id, body: item.body })}>{t("community.edit")}</Button><Button size="sm" variant="danger" onClick={() => onDelete(item)}>{t("community.delete")}</Button></>}</div></li>;
}

function formatDate(value, locale) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
