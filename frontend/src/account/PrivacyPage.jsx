import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { accountLibraryApi } from "./accountLibraryApi.js";
import { ConfirmDialog } from "./PersonalLibraryPage.jsx";
import { createProfileApi } from "./profileApi.js";

export function PrivacyPage({ csrfTokenProvider, initialMe, libraryApi = accountLibraryApi, onProfileUpdated, onSessionExpired }) {
  const { t } = useTranslation("account");
  const profileApi = useMemo(() => createProfileApi({ csrfTokenProvider }), [csrfTokenProvider]);
  const [historyEnabled, setHistoryEnabled] = useState(initialMe?.profile?.isHistoryEnabled === true);
  const [confirmation, setConfirmation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ kind: "", text: "" });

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

      <section className="account-security-section" aria-labelledby="privacy-future-title">
        <h2 id="privacy-future-title">{t("privacy.futureTitle")}</h2><p>{t("privacy.futureDescription")}</p>
        <div className="account-library-list">
          <div className="account-library-item" aria-disabled="true"><div><strong>{t("privacy.exportTitle")}</strong><p>{t("privacy.futureUnavailable")}</p></div></div>
          <div className="account-library-item" aria-disabled="true"><div><strong>{t("privacy.closureTitle")}</strong><p>{t("privacy.futureUnavailable")}</p></div></div>
        </div>
      </section>
      <a className="account-library-back" href="/account">{t("signedIn.back")}</a>

      {confirmation && <ConfirmDialog title={t(confirmation === "disable" ? "privacy.confirmDisableTitle" : "privacy.confirmClearTitle")} description={t(confirmation === "disable" ? "privacy.confirmDisableDescription" : "privacy.confirmClearDescription")} confirmLabel={t(confirmation === "disable" ? "privacy.disable" : "privacy.clear")} cancelLabel={t("security.cancel")} onCancel={() => setConfirmation(null)} onConfirm={runConfirmedAction} />}
    </section>
  );
}
