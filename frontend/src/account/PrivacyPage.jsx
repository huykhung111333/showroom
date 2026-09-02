import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { accountLibraryApi } from "./accountLibraryApi.js";
import { ConfirmDialog } from "./PersonalLibraryPage.jsx";
import { createProfileApi } from "./profileApi.js";

export function PrivacyPage({ csrfTokenProvider, googleAuthEnabled = false, initialMe, libraryApi = accountLibraryApi, onProfileUpdated, onSessionExpired }) {
  const { t } = useTranslation("account");
  const profileApi = useMemo(() => createProfileApi({ csrfTokenProvider }), [csrfTokenProvider]);
  const [historyEnabled, setHistoryEnabled] = useState(initialMe?.profile?.isHistoryEnabled === true);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ kind: "", text: "" });
  const [exporting, setExporting] = useState(false);
  const [closure, setClosure] = useState({ open: false, password: "", error: null, closed: false });

  async function runConfirmedAction() {
    const action = confirmation;
    setConfirmation(null);
    setBusy(true);
    setMessage({ kind: "", text: "" });
    try {
      if (action === "disable") {
        const payload = await profileApi.updateProfile({ isHistoryEnabled: false });
        setHistoryEnabled(false);
        onProfileUpdated?.(payload);
        setMessage({ kind: "success", text: t("privacy.disabled") });
      } else {
        await libraryApi.clearRecentlyViewed();
        setMessage({ kind: "success", text: t("privacy.cleared") });
      }
    } catch (error) {
      if (error.status === 401) onSessionExpired?.();
      setMessage({ kind: "error", text: t(action === "disable" ? "privacy.errors.disable" : "privacy.errors.clear") });
    } finally {
      setBusy(false);
    }
  }

  async function handleExport() {
    setExporting(true);
    setMessage({ kind: "", text: "" });
    try {
      const data = await profileApi.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `showroom-account-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      if (error.status === 401) onSessionExpired?.();
      else setMessage({ kind: "error", text: t("privacy.errors.export") });
    } finally {
      setExporting(false);
    }
  }

  async function handleCloseAccount(event) {
    event.preventDefault();
    setBusy(true);
    setClosure((current) => ({ ...current, error: null }));
    try {
      await profileApi.closeAccount(closure.password);
      setClosure({ open: false, password: "", error: null, closed: true });
    } catch (error) {
      setClosure((current) => ({
        ...current,
        password: "",
        error: error.status === 401 ? "wrongPassword" : "generic",
      }));
    } finally {
      setBusy(false);
    }
  }

  async function startGoogleClosure() {
    setBusy(true);
    setClosure((current) => ({ ...current, error: null }));
    try {
      const { authorizationUrl } = await profileApi.startGoogleClosure();
      window.location.assign(authorizationUrl);
    } catch (error) {
      if (error.status === 401) onSessionExpired?.();
      else setClosure((current) => ({ ...current, error: "generic" }));
    } finally {
      setBusy(false);
    }
  }

  if (closure.closed) {
    return (
      <section className="account-profile account-security" aria-labelledby="privacy-title">
        <header><p className="account-eyebrow">{t("privacy.eyebrow")}</p><h1 id="privacy-title">{t("privacy.closedTitle")}</h1><p>{t("privacy.closedDescription")}</p></header>
        <a className="ui-button ui-button--primary ui-button--lg" href="/">{t("privacy.closedHomeLink")}</a>
      </section>
    );
  }

  const isGoogleOnly = googleAuthEnabled && initialMe?.authentication?.hasPassword === false && initialMe?.authentication?.googleLinked === true;

  return (
    <section className="account-profile account-security" aria-labelledby="privacy-title">
      <header><p className="account-eyebrow">{t("privacy.eyebrow")}</p><h1 id="privacy-title">{t("privacy.title")}</h1><p>{t("privacy.description")}</p></header>
      {message.text && <p className={message.kind === "error" ? "account-form-error" : "account-save-success"} role={message.kind === "error" ? "alert" : "status"}>{message.text}</p>}

      <section className="account-security-section" aria-labelledby="privacy-history-title">
        <h2 id="privacy-history-title">{t("privacy.historyTitle")}</h2>
        <p>{t("privacy.historyDescription")}</p>
        <p><strong>{t(historyEnabled ? "privacy.enabled" : "privacy.notEnabled")}</strong></p>
        <div className="account-actions">
          {historyEnabled && <Button disabled={busy} variant="danger" onClick={() => setConfirmation("disable")}>{t("privacy.disable")}</Button>}
          <Button disabled={busy} onClick={() => setConfirmation("clear")}>{t("privacy.clear")}</Button>
        </div>
      </section>

      <section className="account-security-section" aria-labelledby="privacy-export-title">
        <h2 id="privacy-export-title">{t("privacy.exportTitle")}</h2>
        <p>{t("privacy.exportDescription")}</p>
        <div className="account-actions">
          <Button disabled={exporting} onClick={handleExport}>{t(exporting ? "privacy.exporting" : "privacy.exportAction")}</Button>
        </div>
      </section>

      <section className="account-security-section" aria-labelledby="privacy-closure-title">
        <h2 id="privacy-closure-title">{t("privacy.closureTitle")}</h2>
        <p>{t("privacy.closureDescription")}</p>
        {!closure.open && (
          <div className="account-actions">
            <Button disabled={busy} variant="danger" onClick={() => setClosure({ open: true, password: "", error: null, closed: false })}>
              {t("privacy.closureAction")}
            </Button>
          </div>
        )}
        {closure.open && isGoogleOnly && (
          <div>
            <p>{t("privacy.googleClosureDescription")}</p>
            {closure.error && <p className="account-form-error" role="alert">{t(`privacy.closureErrors.${closure.error}`)}</p>}
            <div className="account-actions">
              <Button disabled={busy} type="button" variant="danger" onClick={startGoogleClosure}>{t(busy ? "privacy.googleClosureStarting" : "privacy.googleClosureAction")}</Button>
              <Button disabled={busy} type="button" onClick={() => setClosure({ open: false, password: "", error: null, closed: false })}>{t("security.cancel")}</Button>
            </div>
          </div>
        )}
        {closure.open && !isGoogleOnly && (
          <form onSubmit={handleCloseAccount} noValidate>
            <label className="account-field" htmlFor="privacy-closure-password">
              <span>{t("privacy.closurePasswordLabel")}</span>
              <input
                id="privacy-closure-password"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                aria-invalid={Boolean(closure.error)}
                value={closure.password}
                onChange={(event) => setClosure((current) => ({ ...current, password: event.target.value }))}
              />
              {closure.error && <small className="account-field-error">{t(`privacy.closureErrors.${closure.error}`)}</small>}
            </label>
            <div className="account-actions">
              <Button disabled={busy} type="submit" variant="danger">{t(busy ? "privacy.closureSubmitting" : "privacy.closureConfirm")}</Button>
              <Button disabled={busy} type="button" onClick={() => setClosure({ open: false, password: "", error: null, closed: false })}>{t("security.cancel")}</Button>
            </div>
          </form>
        )}
      </section>
      <a className="account-library-back" href="/account">{t("signedIn.back")}</a>

      {confirmation && <ConfirmDialog title={t(confirmation === "disable" ? "privacy.confirmDisableTitle" : "privacy.confirmClearTitle")} description={t(confirmation === "disable" ? "privacy.confirmDisableDescription" : "privacy.confirmClearDescription")} confirmLabel={t(confirmation === "disable" ? "privacy.disable" : "privacy.clear")} cancelLabel={t("security.cancel")} onCancel={() => setConfirmation(null)} onConfirm={runConfirmedAction} />}
    </section>
  );
}
