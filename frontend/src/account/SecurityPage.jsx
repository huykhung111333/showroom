import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound, Laptop, ShieldCheck } from "lucide-react";

import { Button } from "../components/ui/Button.jsx";
import { createProfileApi, profileApi } from "./profileApi.js";
import "./account.css";

export function SecurityPage({ api: providedApi, authentication, csrfTokenProvider, email, googleAuthEnabled = false, onProfileUpdated, onSignedOut, variant = "account" }) {
  const { t, i18n } = useTranslation("account");
  const api = useMemo(
    () => providedApi ?? (csrfTokenProvider ? createProfileApi({ csrfTokenProvider }) : profileApi),
    [csrfTokenProvider, providedApi],
  );
  const [sessions, setSessions] = useState({ status: "loading", data: [] });
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [passwordErrors, setPasswordErrors] = useState({});
  const [googleLink, setGoogleLink] = useState({ password: "", error: null });
  const noticeRef = useRef(null);
  const currentPasswordRef = useRef(null);
  const newPasswordRef = useRef(null);
  const confirmPasswordRef = useRef(null);

  const loadSessions = useCallback(async (signal) => {
    try {
      const payload = await api.listSessions({ limit: 100, offset: 0, signal });
      setSessions({ status: "ready", data: payload.data ?? [] });
    } catch (error) {
      if (error.name === "AbortError") return;
      if (error.status === 401) onSignedOut?.();
      else setSessions({ status: "error", data: [] });
    }
  }, [api, onSignedOut]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => loadSessions(controller.signal));
    return () => controller.abort();
  }, [loadSessions]);

  function retrySessions() {
    setSessions({ status: "loading", data: [] });
    loadSessions();
  }

  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  async function confirmRevocation() {
    const pending = confirmation;
    setConfirmation(null);
    if (!pending) return;
    if (pending.kind === "others") await revokeOthers();
    else await revokeSession(pending.session);
  }

  async function revokeSession(session) {
    setBusy(session.id);
    setNotice(null);
    try {
      await api.revokeSession(session.id);
      if (session.isCurrent) {
        onSignedOut?.();
        return;
      }
      setSessions((current) => ({ ...current, data: current.data.filter((item) => item.id !== session.id) }));
      setNotice({ type: "success", message: t("security.sessionRevoked") });
    } catch (error) {
      if (error.status === 401) onSignedOut?.();
      else setNotice({ type: "error", message: t(error.name === "TimeoutError" ? "security.errors.timeout" : "security.errors.revoke") });
    } finally {
      setBusy(null);
    }
  }

  async function revokeOthers() {
    setBusy("others");
    setNotice(null);
    try {
      await api.revokeOtherSessions();
      setSessions((current) => ({ ...current, data: current.data.filter((session) => session.isCurrent) }));
      setNotice({ type: "success", message: t("security.othersRevoked") });
    } catch (error) {
      if (error.status === 401) onSignedOut?.();
      else setNotice({ type: "error", message: t(error.name === "TimeoutError" ? "security.errors.timeout" : "security.errors.revoke") });
    } finally {
      setBusy(null);
    }
  }

  async function changePassword(event) {
    event.preventDefault();
    const errors = validatePasswords(passwords);
    setPasswordErrors(errors);
    const firstInvalid = ["currentPassword", "newPassword", "confirmPassword"].find((field) => errors[field]);
    if (firstInvalid) {
      ({ currentPassword: currentPasswordRef, newPassword: newPasswordRef, confirmPassword: confirmPasswordRef })[firstInvalid].current?.focus();
      return;
    }
    setBusy("password");
    setNotice(null);
    try {
      const payload = await api.changePassword({ currentPassword: passwords.currentPassword, newPassword: passwords.newPassword });
      setPasswords({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setPasswordErrors({});
      setSessions((current) => ({ ...current, data: current.data.filter((session) => session.isCurrent) }));
      setNotice({ type: "success", message: t("security.passwordChanged") });
      onProfileUpdated?.(payload);
    } catch (error) {
      if (error.status === 401 && /current password/i.test(error.message)) {
        setPasswordErrors({ currentPassword: "wrongPassword" });
        currentPasswordRef.current?.focus();
      } else if (error.status === 401) {
        onSignedOut?.();
      } else {
        setNotice({ type: "error", message: t(error.name === "TimeoutError" ? "security.errors.timeout" : "security.errors.password") });
      }
    } finally {
      setBusy(null);
    }
  }

  async function startGoogleLink(event) {
    event.preventDefault();
    if (!googleLink.password) {
      setGoogleLink((current) => ({ ...current, error: "required" }));
      return;
    }
    setBusy("google-link");
    setGoogleLink((current) => ({ ...current, error: null }));
    try {
      const { authorizationUrl } = await api.startGoogleLink(googleLink.password);
      window.location.assign(authorizationUrl);
    } catch (error) {
      if (error.status === 401 && /current password/i.test(error.message)) {
        setGoogleLink({ password: "", error: "wrongPassword" });
      } else if (error.status === 401) {
        onSignedOut?.();
      } else {
        setGoogleLink((current) => ({ ...current, error: "generic" }));
      }
    } finally {
      setBusy(null);
    }
  }

  const rootClass = variant === "admin" ? "admin-card account-security admin-self-service" : "account-profile account-security";
  const fieldClass = variant === "admin" ? "account-security-field" : "account-field";
  const actionClass = variant === "admin" ? "admin-form-actions" : "account-profile-actions";
  const otherCount = sessions.data.filter((session) => !session.isCurrent).length;
  const currentCount = sessions.data.filter((session) => session.isCurrent).length;
  const Title = variant === "admin" ? "h2" : "h1";
  const PanelTitle = variant === "admin" ? "h3" : "h2";
  const adminPanelClass = variant === "admin" ? " account-security-section--admin admin-self-service-panel" : "";
  return (
    <section className={rootClass} aria-labelledby="security-title">
      <header className={variant === "admin" ? "admin-self-service__header admin-security-page__header" : undefined}>
        {variant === "admin" && <span className="admin-security-page__icon"><ShieldCheck aria-hidden="true" /></span>}
        <p className={variant === "account" ? "account-eyebrow" : undefined}>{t("security.eyebrow")}</p><Title id="security-title">{t("security.title")}</Title><p>{t("security.description")}</p>
      </header>
      {notice && <p ref={noticeRef} tabIndex={-1} role={notice.type === "error" ? "alert" : "status"} className={noticeClass(variant, notice.type)}>{notice.message}</p>}

      {variant === "admin" && <dl className="admin-security-overview" aria-label={t("security.title")}>
        <SecurityMetric icon={Laptop} label={t("security.current")} value={sessions.status === "ready" ? currentCount : "—"} />
        <SecurityMetric icon={ShieldCheck} label={t("security.sessionsTitle")} value={sessions.status === "ready" ? sessions.data.length : "—"} />
        <SecurityMetric icon={KeyRound} label={t("security.otherSessions")} value={sessions.status === "ready" ? otherCount : "—"} />
      </dl>}

      <section className={`account-security-section${adminPanelClass}`} aria-labelledby="security-sessions-title">
        <header className={variant === "admin" ? "admin-self-service-panel__header" : undefined}>{variant === "admin" && <Laptop aria-hidden="true" />}<div><PanelTitle id="security-sessions-title">{t("security.sessionsTitle")}</PanelTitle><p>{t("security.sessionsDescription")}</p></div></header>
        {sessions.status === "loading" && (variant === "admin" ? <AdminSecuritySessionsSkeleton label={t("security.loading")} /> : <p role="status">{t("security.loading")}</p>)}
        {sessions.status === "error" && <div role="alert"><p>{t("security.errors.load")}</p><Button type="button" onClick={retrySessions}>{t("security.retry")}</Button></div>}
        {sessions.status === "ready" && (
          <>
            <ul className="account-session-list">
              {sessions.data.map((session) => (
                <li className="account-session-item" key={session.id}>
                  <div><h3 title={session.userAgent || undefined}>{formatUserAgent(session.userAgent) || t("security.unknownDevice")} {session.isCurrent && <strong>— {t("security.current")}</strong>}</h3><p>{t("security.ip", { value: session.ipAddress || t("security.unknown") })}</p><p>{t("security.lastUsed", { value: formatDate(session.lastUsedAt, i18n.language) })}</p><p>{t("security.expires", { value: formatDate(session.expiresAt, i18n.language) })}</p></div>
                  <Button type="button" variant="danger" disabled={Boolean(busy)} onClick={() => setConfirmation({ kind: "session", session })}>{t(session.isCurrent ? "security.signOutHere" : "security.revoke")}</Button>
                </li>
              ))}
            </ul>
            {sessions.data.length === 0 && <p>{t("security.empty")}</p>}
            <div className={actionClass}><Button type="button" variant="danger" disabled={!otherCount || Boolean(busy)} onClick={() => setConfirmation({ kind: "others" })}>{t("security.revokeOthers")}</Button></div>
          </>
        )}
      </section>

      <section className={`account-security-section${adminPanelClass}`} aria-labelledby="security-password-title">
        <header className={variant === "admin" ? "admin-self-service-panel__header" : undefined}>{variant === "admin" && <KeyRound aria-hidden="true" />}<div><PanelTitle id="security-password-title">{t("security.passwordTitle")}</PanelTitle><p>{t("security.passwordDescription")}</p></div></header>
        <form className="account-security-form" onSubmit={changePassword} noValidate>
          {email && <input className="sr-only" type="text" name="username" autoComplete="username" value={email} readOnly tabIndex={-1} aria-hidden="true" />}
          <SecurityField className={fieldClass} error={passwordErrors.currentPassword && t(`security.validation.${passwordErrors.currentPassword}`)} id="security-current-password" label={t("security.currentPassword")}><input ref={currentPasswordRef} id="security-current-password" name="currentPassword" type="password" autoComplete="current-password" value={passwords.currentPassword} aria-invalid={Boolean(passwordErrors.currentPassword)} aria-describedby={passwordErrors.currentPassword ? "security-current-password-error" : undefined} onChange={(event) => setPasswordField("currentPassword", event.target.value)} /></SecurityField>
          <SecurityField className={fieldClass} error={passwordErrors.newPassword && t(`security.validation.${passwordErrors.newPassword}`)} id="security-new-password" label={t("security.newPassword")}><input ref={newPasswordRef} id="security-new-password" name="newPassword" type="password" autoComplete="new-password" value={passwords.newPassword} aria-invalid={Boolean(passwordErrors.newPassword)} aria-describedby={passwordErrors.newPassword ? "security-new-password-error" : undefined} onChange={(event) => setPasswordField("newPassword", event.target.value)} /></SecurityField>
          <SecurityField className={fieldClass} error={passwordErrors.confirmPassword && t(`security.validation.${passwordErrors.confirmPassword}`)} id="security-confirm-password" label={t("security.confirmPassword")}><input ref={confirmPasswordRef} id="security-confirm-password" name="confirmPassword" type="password" autoComplete="new-password" value={passwords.confirmPassword} aria-invalid={Boolean(passwordErrors.confirmPassword)} aria-describedby={passwordErrors.confirmPassword ? "security-confirm-password-error" : undefined} onChange={(event) => setPasswordField("confirmPassword", event.target.value)} /></SecurityField>
          <div className={actionClass}><Button type="submit" variant="primary" disabled={Boolean(busy)}>{t(busy === "password" ? "security.changingPassword" : "security.changePassword")}</Button></div>
        </form>
      </section>

      {variant === "account" && googleAuthEnabled && authentication?.hasPassword && !authentication?.googleLinked && (
        <section className="account-security-section" aria-labelledby="security-google-link-title">
          <header><div><PanelTitle id="security-google-link-title">{t("security.googleLinkTitle")}</PanelTitle><p>{t("security.googleLinkDescription")}</p></div></header>
          <form className="account-security-form" onSubmit={startGoogleLink} noValidate>
            <SecurityField className={fieldClass} error={googleLink.error && t(`security.googleLinkErrors.${googleLink.error}`)} id="security-google-link-password" label={t("security.currentPassword")}><input id="security-google-link-password" name="googleLinkPassword" type="password" autoComplete="current-password" value={googleLink.password} aria-invalid={Boolean(googleLink.error)} onChange={(event) => setGoogleLink({ password: event.target.value, error: null })} /></SecurityField>
            <div className={actionClass}><Button type="submit" variant="secondary" disabled={Boolean(busy)}>{t(busy === "google-link" ? "security.googleLinkStarting" : "security.googleLinkAction")}</Button></div>
          </form>
        </section>
      )}

      {confirmation && <ConfirmActionDialog title={t("security.confirmTitle")} description={t(confirmation.kind === "others" ? "security.confirmOthers" : confirmation.session.isCurrent ? "security.confirmCurrent" : "security.confirmSession")} confirmLabel={t(confirmation.kind === "others" ? "security.revokeOthers" : confirmation.session.isCurrent ? "security.signOutHere" : "security.revoke")} cancelLabel={t("security.cancel")} onCancel={() => setConfirmation(null)} onConfirm={confirmRevocation} />}
    </section>
  );

  function setPasswordField(field, value) {
    setPasswords((current) => ({ ...current, [field]: value }));
    setPasswordErrors((current) => ({ ...current, [field]: undefined }));
  }
}

function SecurityMetric({ icon: Icon, label, value }) {
  return <div className="admin-security-overview__item"><Icon aria-hidden="true" /><dt>{label}</dt><dd>{value}</dd></div>;
}

function AdminSecuritySessionsSkeleton({ label }) {
  return <div className="admin-security-sessions-skeleton" aria-busy="true" aria-label={label}>
    <span className="skeleton" /><span className="skeleton" /><span className="skeleton" />
  </div>;
}

function ConfirmActionDialog({ title, description, confirmLabel, cancelLabel, onConfirm, onCancel }) {
  const titleId = useId();
  const cancelRef = useRef(null);
  const confirmRef = useRef(null);
  const previousFocusRef = useRef(null);
  useEffect(() => {
    previousFocusRef.current = document.activeElement;
    confirmRef.current?.focus();
    return () => previousFocusRef.current?.focus?.();
  }, []);
  function onKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    } else if (event.key === "Tab" && event.shiftKey && event.target === cancelRef.current) {
      event.preventDefault();
      confirmRef.current?.focus();
    } else if (event.key === "Tab" && !event.shiftKey && event.target === confirmRef.current) {
      event.preventDefault();
      cancelRef.current?.focus();
    }
  }
  return <div className="account-confirm-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}><div className="account-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={onKeyDown}><h2 id={titleId}>{title}</h2><p>{description}</p><div className="account-confirm-actions"><Button ref={cancelRef} type="button" onClick={onCancel}>{cancelLabel}</Button><Button ref={confirmRef} type="button" variant="danger" onClick={onConfirm}>{confirmLabel}</Button></div></div></div>;
}

function SecurityField({ children, className, error, id, label }) {
  return <label className={className} htmlFor={id}><span>{label}</span>{children}{error && <small id={`${id}-error`} role="alert">{error}</small>}</label>;
}

function validatePasswords(values) {
  const errors = {};
  if (!values.currentPassword) errors.currentPassword = "required";
  if (values.newPassword.length < 12 || values.newPassword.length > 128) errors.newPassword = "length";
  if (values.confirmPassword !== values.newPassword) errors.confirmPassword = "mismatch";
  return errors;
}

function noticeClass(variant, type) {
  if (variant === "admin") return type === "error" ? "admin-error" : "admin-success";
  return type === "error" ? "account-form-error" : "account-save-success";
}

const OS_PATTERNS = [
  [/Windows/, "Windows"],
  [/Mac OS X/, "macOS"],
  [/iPhone|iPad|iPod/, "iOS"],
  [/Android/, "Android"],
  [/Linux/, "Linux"],
];
const BROWSER_PATTERNS = [
  [/Edg\//, "Edge"],
  [/OPR\//, "Opera"],
  [/Chrome\//, "Chrome"],
  [/Firefox\//, "Firefox"],
  [/Safari\//, "Safari"],
];

function formatUserAgent(userAgent) {
  if (!userAgent) return null;
  const browser = BROWSER_PATTERNS.find(([pattern]) => pattern.test(userAgent))?.[1];
  const os = OS_PATTERNS.find(([pattern]) => pattern.test(userAgent))?.[1];
  if (browser && os) return `${browser} · ${os}`;
  return browser || os || null;
}

function formatDate(value, locale) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(date);
}
