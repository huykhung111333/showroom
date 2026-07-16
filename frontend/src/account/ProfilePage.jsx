import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { AvatarEditor } from "./AvatarPicture.jsx";
import { profileApi } from "./profileApi.js";
import {
  applyProfilePreferences,
  buildProfileDraft,
  normalizeProfileDraft,
  serverFieldErrors,
  validateProfileDraft,
} from "./profilePreferences.js";

const FIELD_ORDER = ["displayName", "locale", "theme", "timezone"];

export function ProfilePage({ initialMe, onProfileUpdated, onSessionExpired }) {
  const { t, i18n } = useTranslation("account");
  const [state, setState] = useState({ status: "loading", payload: initialMe, error: null });
  const [draft, setDraft] = useState(() => buildProfileDraft(initialMe));
  const [savedDraft, setSavedDraft] = useState(() => buildProfileDraft(initialMe));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const formRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    profileApi.loadProfile({ signal: controller.signal })
      .then((payload) => {
        const nextDraft = buildProfileDraft(payload);
        setState({ status: "ready", payload, error: null });
        setDraft(nextDraft);
        setSavedDraft(nextDraft);
        applyProfilePreferences(payload.profile, { i18n });
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        if (error.status === 401) onSessionExpired?.();
        else setState({ status: "error", payload: null, error });
      });
    return () => controller.abort();
  }, [i18n, onSessionExpired]);

  function updateField(field, value) {
    setDraft((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined, form: undefined }));
    setSaved(false);
  }

  function updateAvatar(avatarUrl) {
    const payload = { ...state.payload, user: { ...state.payload?.user, avatarUrl } };
    setState((current) => ({ ...current, payload }));
    onProfileUpdated?.(payload);
  }

  async function save(event) {
    event.preventDefault();
    const clientErrors = validateProfileDraft(draft);
    setErrors(clientErrors);
    const firstInvalid = FIELD_ORDER.find((field) => clientErrors[field]);
    if (firstInvalid) {
      formRef.current?.elements.namedItem(firstInvalid)?.focus();
      return;
    }

    setSaving(true);
    setSaved(false);
    try {
      const payload = await profileApi.updateProfile(normalizeProfileDraft(draft));
      const nextDraft = buildProfileDraft(payload);
      setState({ status: "ready", payload, error: null });
      setDraft(nextDraft);
      setSavedDraft(nextDraft);
      setErrors({});
      setSaved(true);
      await applyProfilePreferences(payload.profile, { i18n });
      onProfileUpdated?.(payload);
    } catch (error) {
      if (error.status === 401) onSessionExpired?.();
      else {
        const fieldErrors = serverFieldErrors(error);
        setErrors(Object.keys(fieldErrors).length ? fieldErrors : { form: error.name === "TimeoutError" ? t("profile.errors.timeout") : t("profile.errors.save") });
      }
    } finally {
      setSaving(false);
    }
  }

  if (state.status === "loading") return <ProfileStatus>{t("profile.loading")}</ProfileStatus>;
  if (state.status === "error") return <ProfileStatus error>{t("profile.errors.load")}</ProfileStatus>;

  const dirty = JSON.stringify(normalizeProfileDraft(draft)) !== JSON.stringify(normalizeProfileDraft(savedDraft));
  return (
    <section className="account-profile" aria-labelledby="account-profile-title">
      <header>
        <p className="account-eyebrow">{t("profile.eyebrow")}</p>
        <h1 id="account-profile-title">{t("profile.title")}</h1>
        <p>{t("profile.description")}</p>
      </header>

      <form onSubmit={save} ref={formRef} noValidate>
        <AvatarEditor
          api={profileApi}
          avatarUrl={state.payload?.user?.avatarUrl}
          displayName={draft.displayName || state.payload?.user?.email}
          onAvatarChanged={updateAvatar}
          onSessionExpired={onSessionExpired}
          t={t}
        />
        <ProfileField error={errors.displayName} label={t("fields.displayName")} name="displayName" t={t}>
          <input name="displayName" id="profile-displayName" maxLength={200} value={draft.displayName} aria-invalid={Boolean(errors.displayName)} aria-describedby={errors.displayName ? "profile-displayName-error" : undefined} onChange={(event) => updateField("displayName", event.target.value)} />
        </ProfileField>
        <ProfileField hint={t("profile.readOnlyHint")} label={t("fields.email")} name="email" t={t}>
          <input name="email" id="profile-email" readOnly value={state.payload?.user?.email ?? ""} />
        </ProfileField>
        <ProfileField hint={t("profile.readOnlyHint")} label={t("profile.accountType")} name="accountType" t={t}>
          <input name="accountType" id="profile-accountType" readOnly value={state.payload?.user?.accountType ?? "CUSTOMER"} />
        </ProfileField>
        <div className="account-profile-grid">
          <ProfileField error={errors.locale} label={t("profile.locale")} name="locale" t={t}>
            <select name="locale" id="profile-locale" value={draft.locale} aria-invalid={Boolean(errors.locale)} aria-describedby={errors.locale ? "profile-locale-error" : undefined} onChange={(event) => updateField("locale", event.target.value)}>
              <option value="vi">Tiếng Việt</option>
              <option value="en">English</option>
            </select>
          </ProfileField>
          <ProfileField error={errors.theme} label={t("profile.theme")} name="theme" t={t}>
            <select name="theme" id="profile-theme" value={draft.theme} aria-invalid={Boolean(errors.theme)} aria-describedby={errors.theme ? "profile-theme-error" : undefined} onChange={(event) => updateField("theme", event.target.value)}>
              <option value="system">{t("profile.themes.system")}</option>
              <option value="light">{t("profile.themes.light")}</option>
              <option value="dark">{t("profile.themes.dark")}</option>
            </select>
          </ProfileField>
        </div>
        <ProfileField error={errors.timezone} hint={t("profile.timezoneHint")} label={t("profile.timezone")} name="timezone" t={t}>
          <input name="timezone" id="profile-timezone" list="profile-timezones" value={draft.timezone} aria-invalid={Boolean(errors.timezone)} aria-describedby={errors.timezone ? "profile-timezone-error" : undefined} onChange={(event) => updateField("timezone", event.target.value)} />
          <datalist id="profile-timezones">
            <option value="Asia/Ho_Chi_Minh" />
            <option value="Asia/Bangkok" />
            <option value="Asia/Singapore" />
            <option value="Europe/London" />
            <option value="America/New_York" />
          </datalist>
        </ProfileField>
        <label className="account-profile-history">
          <input name="isHistoryEnabled" type="checkbox" checked={draft.isHistoryEnabled} onChange={(event) => updateField("isHistoryEnabled", event.target.checked)} />
          <span><strong>{t("profile.historyTitle")}</strong><small>{t("profile.historyDescription")}</small></span>
        </label>

        {errors.form && <p className="account-form-error" role="alert">{errors.form}</p>}
        {saved && <p className="account-save-success" role="status">{t("profile.saved")}</p>}
        <div className="account-profile-actions">
          <Button type="submit" variant="primary" disabled={!dirty || saving}>
            {t(saving ? "profile.saving" : "profile.save")}
          </Button>
        </div>
      </form>
    </section>
  );
}

function ProfileField({ children, error, hint, label, name, t }) {
  return (
    <label className="account-field" htmlFor={`profile-${name}`}>
      <span>{label}</span>
      {children}
      {hint && !error && <small>{hint}</small>}
      {error && <small className="account-field-error" id={`profile-${name}-error`}>{t(`validation.${error}`, { defaultValue: error })}</small>}
    </label>
  );
}

function ProfileStatus({ children, error = false }) {
  return <div className={`account-status${error ? " account-status--error" : ""}`} role={error ? "alert" : "status"}>{children}</div>;
}
