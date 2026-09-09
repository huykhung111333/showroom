import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { publicCommunityApi } from "../communityPublicApi.js";
import { consumeAccountIntent, discardAccountIntent, readAccountIntent, saveAccountIntent } from "../../account/accountIntent.js";
import { LoginPromptDialog } from "./LoginPromptDialog.jsx";

const PAGE_SIZE = 12;
const REPORT_REASONS = ["SPAM", "ABUSE", "HATE", "HARASSMENT", "PRIVACY", "ILLEGAL", "OTHER"];

export function CommunityPanel({ kind, targetId, api = publicCommunityApi }) {
  const { t, i18n } = useTranslation("public");
  const [state, setState] = useState({ status: "loading", available: false, customer: null, data: [], nextCursor: null, error: null });
  const [form, setForm] = useState({ rating: "5", body: "" });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [reportingId, setReportingId] = useState(null);
  const [reportError, setReportError] = useState("");
  const [promptOpen, setPromptOpen] = useState(false);
  const headingRef = useRef(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    api.getAvailability()
      .then(async ({ available, customer }) => {
        if (!available) return { available, customer, data: [], nextCursor: null };
        const page = await api.list(kind, targetId, { limit: PAGE_SIZE, signal: controller.signal });
        return { available, customer, ...page };
      })
      .then((payload) => {
        if (!active) return;
        const intent = readAccountIntent();
        if (payload.customer && intent?.kind === (kind === "reviews" ? "review" : "comment") && intent.targetId === targetId) {
          setForm((current) => ({ ...current, ...intent.draft }));
        }
        setState({ status: "ready", error: null, ...payload });
      })
      .catch((error) => {
        if (active && error.name !== "AbortError") setState((current) => ({ ...current, status: "error", error }));
      });
    return () => { active = false; controller.abort(); };
  }, [api, kind, targetId]);

  if (state.status === "loading") return null;
  if (state.status === "error" || !state.available) return null;

  const label = kind === "reviews" ? t("community.reviews") : t("community.comments");

  async function submit(event) {
    event.preventDefault();
    if (!state.customer) {
      saveAccountIntent({ kind: kind === "reviews" ? "review" : "comment", targetType: kind === "reviews" ? "PRODUCT" : "SHOWROOM", targetId, returnTo: window.location.pathname + window.location.search, draft: form });
      setPromptOpen(true);
      return;
    }
    setFormError("");
    setSubmitting(true);
    try {
      const payload = { body: form.body.trim() };
      if (kind === "reviews") payload.rating = Number(form.rating);
      const created = await api.create(kind, targetId, payload);
      setState((current) => ({ ...current, data: [created, ...current.data] }));
      setForm({ rating: "5", body: "" });
      consumeAccountIntent();
      headingRef.current?.focus();
    } catch (error) {
      setFormError(t(error?.status === 401 ? "community.errors.session" : error?.status === 403 ? "community.errors.verify" : "community.errors.submit"));
    } finally {
      setSubmitting(false);
    }
  }

  async function report(id, reason) {
    setReportingId(id);
    setReportError("");
    try {
      await api.report(kind, id, reason);
      setReportingId(null);
    } catch (error) {
      setReportingId(null);
      setReportError(t(error?.status === 401 ? "community.errors.session" : "community.errors.report"));
    }
  }

  async function loadMore() {
    if (!state.nextCursor) return;
    try {
      const page = await api.list(kind, targetId, { limit: PAGE_SIZE, cursor: state.nextCursor });
      setState((current) => ({ ...current, data: [...current.data, ...page.data], nextCursor: page.nextCursor }));
    } catch {
      setReportError(t("community.errors.load"));
    }
  }

  return (
    <section className="public-community" aria-labelledby={`community-${kind}-${targetId}`}>
      <header className="public-community__heading">
        <p className="public-content-badge">{t("community.eyebrow")}</p>
        <h2 id={`community-${kind}-${targetId}`} ref={headingRef} tabIndex="-1">{label}</h2>
      </header>
      {(
        <form className="public-community__form" onSubmit={submit}>
          {kind === "reviews" && <label>{t("community.rating")}<select value={form.rating} onChange={(event) => setForm((current) => ({ ...current, rating: event.target.value }))}>{[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{t("community.ratingValue", { value: rating })}</option>)}</select></label>}
          <label>{t("community.writeLabel")}<textarea required maxLength="8000" value={form.body} onChange={(event) => setForm((current) => ({ ...current, body: event.target.value }))} /></label>
          {formError && <p role="alert" className="public-community__error">{formError}</p>}
          <button type="submit" className="public-landing-button" disabled={submitting}>{t(submitting ? "community.submitting" : "community.submit")}</button>
        </form>
      )}
      {state.data.length === 0 ? <p className="public-community__empty">{t("community.empty")}</p> : (
        <ul className="public-community__list">
          {state.data.map((item) => <li key={item.id} className="public-community__item"><div><strong>{item.displayName}</strong>{kind === "reviews" && <span className="public-community__rating">{t("community.ratingValue", { value: item.rating })}</span>}<p>{item.body}</p><time dateTime={item.createdAt}>{formatDate(item.createdAt, i18n.language)}</time></div>{state.customer && <ReportControl disabled={reportingId === item.id} onReport={(reason) => report(item.id, reason)} t={t} />}</li>)}
        </ul>
      )}
      {reportError && <p role="alert" className="public-community__error">{reportError}</p>}
      {promptOpen && <LoginPromptDialog description={t("community.signIn")} loginLabel={t("nav.login")} onAuthenticated={(customer) => { setState((current) => ({ ...current, customer: api.setCustomer?.(customer) ?? customer })); setPromptOpen(false); }} onClose={() => { discardAccountIntent({ kind: kind === "reviews" ? "review" : "comment", targetType: kind === "reviews" ? "PRODUCT" : "SHOWROOM", targetId }); setPromptOpen(false); }} returnTo={window.location.pathname + window.location.search} title={t("community.writeLabel")} />}
      {state.nextCursor && <button type="button" className="public-landing-button public-landing-button--secondary" onClick={loadMore}>{t("community.loadMore")}</button>}
    </section>
  );
}

function ReportControl({ disabled, onReport, t }) {
  const [reason, setReason] = useState("SPAM");
  return <form className="public-community__report" onSubmit={(event) => { event.preventDefault(); onReport(reason); }}><label>{t("community.reportReason")}<select disabled={disabled} value={reason} onChange={(event) => setReason(event.target.value)}>{REPORT_REASONS.map((value) => <option key={value} value={value}>{t(`community.reasons.${value}`)}</option>)}</select></label><button type="submit" disabled={disabled}>{t(disabled ? "community.reporting" : "community.report")}</button></form>;
}

function formatDate(value, locale) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date);
}
