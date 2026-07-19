import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { accountLibraryApi } from "./accountLibraryApi.js";

const PAGE_SIZE = 12;

export function PersonalLibraryPage({ api = accountLibraryApi, mode, onSessionExpired }) {
  const { t, i18n } = useTranslation("account");
  const [filter, setFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState({ status: "loading", data: [], pagination: null, error: null });
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState(false);
  const headingRef = useRef(null);
  const isFavorites = mode === "favorites";

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) setState((current) => ({ ...current, status: "loading", error: null }));
    });
    const method = isFavorites ? "listFavorites" : "listRecentlyViewed";
    api[method]({ targetType: filter || undefined, limit: PAGE_SIZE, offset, signal: controller.signal })
      .then((payload) => setState({ status: "ready", data: payload.data, pagination: payload.pagination, error: null }))
      .catch((error) => {
        if (error.name === "AbortError") return;
        if (error.status === 401) onSessionExpired?.();
        setState((current) => ({ ...current, status: "error", error }));
      });
    return () => controller.abort();
  }, [api, filter, isFavorites, offset, onSessionExpired]);

  async function removeFavorite(item) {
    setNotice("");
    try {
      await api.setFavorite(item.targetType, item.targetId, false);
      setState((current) => ({
        ...current,
        data: current.data.filter((entry) => entry !== item),
        pagination: { ...current.pagination, total: Math.max(0, current.pagination.total - 1) },
      }));
      setNotice(t("library.removed"));
      headingRef.current?.focus();
    } catch (error) {
      if (error.status === 401) onSessionExpired?.();
      setNotice(t("library.errors.remove"));
    }
  }

  async function clearHistory() {
    setConfirmation(false);
    setNotice("");
    try {
      await api.clearRecentlyViewed();
      setState({ status: "ready", data: [], pagination: { limit: PAGE_SIZE, offset: 0, total: 0 }, error: null });
      setOffset(0);
      setNotice(t("library.cleared"));
      headingRef.current?.focus();
    } catch (error) {
      if (error.status === 401) onSessionExpired?.();
      setNotice(t("library.errors.clear"));
    }
  }

  const total = state.pagination?.total ?? 0;
  return (
    <section className="account-profile account-library" aria-labelledby="library-title">
      <header>
        <p className="account-eyebrow">{t("library.eyebrow")}</p>
        <h1 id="library-title" ref={headingRef} tabIndex="-1">{t(isFavorites ? "library.favoritesTitle" : "library.recentTitle")}</h1>
        <p>{t(isFavorites ? "library.favoritesDescription" : "library.recentDescription")}</p>
      </header>

      <div className="account-library-toolbar">
        <label className="account-field" htmlFor="library-filter"><span>{t("library.filter")}</span><select id="library-filter" value={filter} onChange={(event) => { setFilter(event.target.value); setOffset(0); }}><option value="">{t("library.all")}</option><option value="PRODUCT">{t("library.products")}</option><option value="SHOWROOM">{t("library.showrooms")}</option></select></label>
        {!isFavorites && total > 0 && <Button variant="danger" onClick={() => setConfirmation(true)}>{t("library.clear")}</Button>}
      </div>

      {notice && <p className="account-library-notice" role="status" tabIndex="-1">{notice}</p>}
      {state.status === "loading" && <p role="status">{t("library.loading")}</p>}
      {state.status === "error" && <p className="account-form-error" role="alert">{t("library.errors.load")}</p>}
      {state.status === "ready" && state.data.length === 0 && <p className="account-library-empty">{t(isFavorites ? "library.emptyFavorites" : "library.emptyRecent")}</p>}
      {state.status === "ready" && state.data.length > 0 && <ul className="account-library-list">{state.data.map((item) => <LibraryItem key={`${item.targetType}:${item.targetId}`} item={item} isFavorites={isFavorites} locale={i18n.language} onRemove={removeFavorite} t={t} />)}</ul>}

      {state.status === "ready" && total > PAGE_SIZE && <nav className="account-library-pagination" aria-label={t("library.pagination")}><Button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>{t("library.previous")}</Button><span>{t("library.pageStatus", { from: offset + 1, to: Math.min(offset + PAGE_SIZE, total), total })}</span><Button disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}>{t("library.next")}</Button></nav>}
      <a className="account-library-back" href="/account">{t("signedIn.back")}</a>
      {confirmation && <ConfirmDialog title={t("library.confirmTitle")} description={t("library.confirmDescription")} confirmLabel={t("library.clear")} cancelLabel={t("security.cancel")} onCancel={() => setConfirmation(false)} onConfirm={clearHistory} />}
    </section>
  );
}

function LibraryItem({ item, isFavorites, locale, onRemove, t }) {
  const target = item.target;
  const href = target && (item.targetType === "PRODUCT" ? `/products/${encodeURIComponent(target.slug || target.id)}` : `/showrooms/${encodeURIComponent(target.slug || target.id)}`);
  return <li className="account-library-item"><div><span className="account-library-type">{t(item.targetType === "PRODUCT" ? "library.product" : "library.showroom")}</span>{href ? <a href={href}>{target.name}</a> : <strong>{t("library.unavailable")}</strong>}{target?.description && <p>{target.description}</p>}<small>{isFavorites ? t("library.savedAt", { value: formatDate(item.createdAt, locale) }) : t("library.viewedAt", { value: formatDate(item.lastViewedAt, locale), count: item.viewCount })}</small></div>{isFavorites && <Button size="sm" onClick={() => onRemove(item)}>{t("library.remove")}</Button>}</li>;
}

export function ConfirmDialog({ title, description, confirmLabel, cancelLabel, onConfirm, onCancel }) {
  const titleId = useId();
  const confirmRef = useRef(null);
  const cancelRef = useRef(null);
  const previousFocusRef = useRef(null);
  useEffect(() => { previousFocusRef.current = document.activeElement; confirmRef.current?.focus(); return () => previousFocusRef.current?.focus?.(); }, []);
  function onKeyDown(event) {
    if (event.key === "Escape") { event.preventDefault(); onCancel(); }
    else if (event.key === "Tab" && !event.shiftKey && event.target === confirmRef.current) { event.preventDefault(); cancelRef.current?.focus(); }
    else if (event.key === "Tab" && event.shiftKey && event.target === cancelRef.current) { event.preventDefault(); confirmRef.current?.focus(); }
  }
  return <div className="account-confirm-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}><div className="account-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}><h2 id={titleId}>{title}</h2><p>{description}</p><div className="account-confirm-actions"><Button ref={cancelRef} onClick={onCancel}>{cancelLabel}</Button><Button ref={confirmRef} variant="danger" onClick={onConfirm}>{confirmLabel}</Button></div></div></div>;
}

function formatDate(value, locale) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
