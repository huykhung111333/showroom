import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { writeStoredLanguage } from "../i18n/languages.js";
import { createProfileApi } from "../account/profileApi.js";
import { AvatarEditor } from "../account/AvatarPicture.jsx";
import { buildProfileDraft, normalizeProfileDraft, serverFieldErrors, validateProfileDraft } from "../account/profilePreferences.js";
import { getCsrfToken } from "./csrfToken.js";
import { applyEffectiveTheme, resolveEffectiveTheme, writeStoredThemePreference } from "./theme.js";

const staffProfileApi = createProfileApi({ csrfTokenProvider: getCsrfToken });
const EDITABLE_FIELDS = ["displayName", "locale", "theme", "timezone"];

export function StaffProfilePage({ me, onProfileUpdated, onSessionExpired }) {
  const { t, i18n } = useTranslation("admin");
  const [state, setState] = useState({ status: "loading", payload: null });
  const [draft, setDraft] = useState(() => buildProfileDraft(me));
  const [savedDraft, setSavedDraft] = useState(() => buildProfileDraft(me));
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const formRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    staffProfileApi.loadProfile({ signal: controller.signal })
      .then(async (payload) => {
        const nextDraft = buildProfileDraft(payload);
        setState({ status: "ready", payload });
        setDraft(nextDraft);
        setSavedDraft(nextDraft);
        await applyStaffPreferences(payload.profile, i18n);
        onProfileUpdated?.(payload);
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        if (error.status === 401) onSessionExpired?.();
        else setState({ status: "error", payload: null });
      });
    return () => controller.abort();
  }, [i18n, onProfileUpdated, onSessionExpired]);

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
    const validationErrors = validateProfileDraft(draft);
    const editableErrors = Object.fromEntries(Object.entries(validationErrors).filter(([field]) => EDITABLE_FIELDS.includes(field)));
    setErrors(editableErrors);
    const firstInvalid = EDITABLE_FIELDS.find((field) => editableErrors[field]);
    if (firstInvalid) {
      formRef.current?.elements.namedItem(firstInvalid)?.focus();
      return;
    }

    const normalized = normalizeProfileDraft(draft);
    const patch = Object.fromEntries(EDITABLE_FIELDS.map((field) => [field, normalized[field]]));
    setSaving(true);
    setSaved(false);
    try {
      const payload = await staffProfileApi.updateProfile(patch);
      const nextDraft = buildProfileDraft(payload);
      setState({ status: "ready", payload });
      setDraft(nextDraft);
      setSavedDraft(nextDraft);
      setErrors({});
      setSaved(true);
      await applyStaffPreferences(payload.profile, i18n);
      onProfileUpdated?.(payload);
    } catch (error) {
      if (error.status === 401) onSessionExpired?.();
      else {
        const fieldErrors = serverFieldErrors(error);
        setErrors(Object.keys(fieldErrors).length ? fieldErrors : { form: t(error.name === "TimeoutError" ? "profile.errors.timeout" : "profile.errors.save") });
      }
    } finally {
      setSaving(false);
    }
  }

  if (state.status === "loading") return <p className="admin-muted" role="status">{t("profile.loading")}</p>;
  if (state.status === "error") return <p className="admin-error" role="alert">{t("profile.errors.load")}</p>;

  const payload = state.payload;
  const organization = payload.organization ?? me.organization;
  const systemRoles = payload.systemRoles ?? me.systemRoles ?? [];
  const organizationRole = payload.organizationRole ?? me.organizationRole;
  const roleLabel = systemRoles.length ? systemRoles.join(", ") : organizationRole || t("profile.noRole");
  const dirty = JSON.stringify(pickEditable(draft)) !== JSON.stringify(pickEditable(savedDraft));

  return (
    <section className="admin-card" aria-labelledby="admin-profile-title">
      <div className="admin-card-header">
        <div>
          <h2 id="admin-profile-title">{t("profile.title")}</h2>
          <p>{t("profile.description")}</p>
        </div>
      </div>
      <form onSubmit={save} ref={formRef} noValidate>
        <AvatarEditor
          api={staffProfileApi}
          avatarUrl={payload.user?.avatarUrl}
          displayName={draft.displayName || payload.user?.email}
          onAvatarChanged={updateAvatar}
          onSessionExpired={onSessionExpired}
          t={t}
          variant="admin"
        />
        <fieldset className="admin-fieldset admin-asset-form-grid">
          <legend>{t("profile.identity")}</legend>
          <StaffField error={errors.displayName} label={t("profile.displayName")} name="displayName" t={t}>
            <input id="staff-profile-displayName" name="displayName" maxLength={200} value={draft.displayName} aria-invalid={Boolean(errors.displayName)} onChange={(event) => updateField("displayName", event.target.value)} />
          </StaffField>
          <StaffField label={t("profile.email")} name="email" t={t} readOnly>
            <input id="staff-profile-email" name="email" readOnly value={payload.user?.email ?? me.user.email ?? ""} />
          </StaffField>
          <StaffField label={t("profile.accountType")} name="accountType" t={t} readOnly>
            <input id="staff-profile-accountType" name="accountType" readOnly value={payload.user?.accountType ?? me.user.accountType ?? "STAFF"} />
          </StaffField>
          <StaffField label={t("profile.role")} name="role" t={t} readOnly>
            <input id="staff-profile-role" name="role" readOnly value={roleLabel} />
          </StaffField>
          <StaffField label={t("profile.organization")} name="organization" t={t} readOnly>
            <input id="staff-profile-organization" name="organization" readOnly value={organization?.name ?? t("profile.systemScope")} />
          </StaffField>
        </fieldset>

        <fieldset className="admin-fieldset admin-asset-form-grid">
          <legend>{t("profile.preferences")}</legend>
          <StaffField error={errors.locale} label={t("profile.locale")} name="locale" t={t}>
            <select id="staff-profile-locale" name="locale" value={draft.locale} aria-invalid={Boolean(errors.locale)} onChange={(event) => updateField("locale", event.target.value)}>
              <option value="vi">Tiếng Việt</option><option value="en">English</option>
            </select>
          </StaffField>
          <StaffField error={errors.theme} label={t("profile.theme")} name="theme" t={t}>
            <select id="staff-profile-theme" name="theme" value={draft.theme} aria-invalid={Boolean(errors.theme)} onChange={(event) => updateField("theme", event.target.value)}>
              <option value="system">{t("profile.themes.system")}</option><option value="light">{t("profile.themes.light")}</option><option value="dark">{t("profile.themes.dark")}</option>
            </select>
          </StaffField>
          <StaffField className="admin-asset-form-grid__full" error={errors.timezone} label={t("profile.timezone")} name="timezone" t={t}>
            <input id="staff-profile-timezone" name="timezone" value={draft.timezone} aria-invalid={Boolean(errors.timezone)} onChange={(event) => updateField("timezone", event.target.value)} />
          </StaffField>
        </fieldset>

        {errors.form && <p className="admin-error" role="alert">{errors.form}</p>}
        {saved && <p className="admin-success" role="status">{t("profile.saved")}</p>}
        <Button type="submit" variant="primary" disabled={!dirty || saving}>{t(saving ? "profile.saving" : "profile.save")}</Button>
      </form>
    </section>
  );
}

function StaffField({ children, className = "", error, label, name, readOnly = false, t }) {
  return (
    <label className={`${className}${readOnly ? " admin-readonly-field" : ""}`.trim()} htmlFor={`staff-profile-${name}`}>
      <span>{label}</span>{children}
      {readOnly && <small className="admin-muted">{t("profile.readOnly")}</small>}
      {error && <small className="admin-error">{t(`profile.validation.${error}`, { defaultValue: error })}</small>}
    </label>
  );
}

function pickEditable(values) {
  const normalized = normalizeProfileDraft(values);
  return Object.fromEntries(EDITABLE_FIELDS.map((field) => [field, normalized[field]]));
}

async function applyStaffPreferences(profile, i18n) {
  if (profile?.locale && i18n.language !== profile.locale) await i18n.changeLanguage(profile.locale);
  if (typeof localStorage !== "undefined") {
    writeStoredLanguage(profile?.locale, localStorage);
    writeStoredThemePreference(profile?.theme, localStorage);
  }
  const prefersDark = typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyEffectiveTheme(resolveEffectiveTheme(profile?.theme, prefersDark), document.documentElement);
}
