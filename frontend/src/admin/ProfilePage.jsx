import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { BadgeCheck, Building2, Palette, UserRound } from "lucide-react";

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

  const loadProfile = useCallback(async (signal) => {
    try {
      const payload = await staffProfileApi.loadProfile({ signal });
      const nextDraft = buildProfileDraft(payload);
      setState({ status: "ready", payload });
      setDraft(nextDraft);
      setSavedDraft(nextDraft);
      await applyStaffPreferences(payload.profile, i18n);
      onProfileUpdated?.(payload);
    } catch (error) {
      if (error.name === "AbortError") return;
      if (error.status === 401) onSessionExpired?.();
      else setState({ status: "error", payload: null });
    }
  }, [i18n, onProfileUpdated, onSessionExpired]);

  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => loadProfile(controller.signal));
    return () => controller.abort();
  }, [loadProfile]);

  function retryProfile() {
    setState({ status: "loading", payload: null });
    loadProfile();
  }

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

  if (state.status === "loading") return <AdminProfileSkeleton label={t("profile.loading")} />;
  if (state.status === "error") return <section className="admin-card admin-self-service admin-self-service--state" aria-labelledby="admin-profile-title"><header className="admin-self-service__header"><h2 id="admin-profile-title">{t("profile.title")}</h2></header><div className="admin-self-service-state" role="alert"><p>{t("profile.errors.load")}</p><Button type="button" onClick={retryProfile}>{t("profile.retry")}</Button></div></section>;

  const payload = state.payload;
  const organization = payload.organization ?? me.organization;
  const systemRoles = payload.systemRoles ?? me.systemRoles ?? [];
  const organizationRole = payload.organizationRole ?? me.organizationRole;
  const roleLabel = systemRoles.length ? systemRoles.join(", ") : organizationRole || t("profile.noRole");
  const dirty = JSON.stringify(pickEditable(draft)) !== JSON.stringify(pickEditable(savedDraft));

  return (
    <section className="admin-card admin-self-service" aria-labelledby="admin-profile-title">
      <header className="admin-self-service__header">
        <div>
          <h2 id="admin-profile-title">{t("profile.title")}</h2>
          <p>{t("profile.description")}</p>
        </div>
      </header>
      <form className="admin-self-service__body admin-profile-workspace" onSubmit={save} ref={formRef} noValidate>
        <section className="admin-profile-hero" aria-label={t("profile.identity")}>
          <div className="admin-profile-hero__avatar">
            <AvatarEditor
              api={staffProfileApi}
              avatarUrl={payload.user?.avatarUrl}
              displayName={draft.displayName || payload.user?.email}
              onAvatarChanged={updateAvatar}
              onSessionExpired={onSessionExpired}
              t={t}
              variant="admin"
            />
          </div>
          <div className="admin-profile-hero__identity">
            <p className="admin-profile-kicker"><BadgeCheck aria-hidden="true" /> {payload.user?.accountType ?? "STAFF"}</p>
            <h3>{draft.displayName || payload.user?.displayName || payload.user?.email}</h3>
            <p className="admin-profile-email">{payload.user?.email ?? me.user.email ?? ""}</p>
            <div className="admin-profile-facts">
              <ProfileFact icon={UserRound} label={t("profile.role")} value={roleLabel} />
              <ProfileFact icon={Building2} label={t("profile.organization")} value={organization?.name ?? t("profile.systemScope")} />
            </div>
          </div>
        </section>

        <section className="admin-self-service-panel" aria-labelledby="profile-identity-title">
          <header className="admin-self-service-panel__header">
            <UserRound aria-hidden="true" />
            <div><h3 id="profile-identity-title">{t("profile.identity")}</h3><p>{t("profile.identityDescription")}</p></div>
          </header>
          <div className="admin-self-service-panel__content admin-profile-editor-grid">
            <StaffField error={errors.displayName} label={t("profile.displayName")} name="displayName" t={t}>
              <input id="staff-profile-displayName" name="displayName" maxLength={200} value={draft.displayName} aria-invalid={Boolean(errors.displayName)} onChange={(event) => updateField("displayName", event.target.value)} />
            </StaffField>
          </div>
        </section>

        <section className="admin-self-service-panel" aria-labelledby="profile-preferences-title">
          <header className="admin-self-service-panel__header">
            <Palette aria-hidden="true" />
            <div><h3 id="profile-preferences-title">{t("profile.preferences")}</h3><p>{t("profile.preferencesDescription")}</p></div>
          </header>
          <div className="admin-self-service-panel__content admin-profile-preferences-grid">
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
            <StaffField className="admin-profile-preferences-grid__full" error={errors.timezone} label={t("profile.timezone")} name="timezone" t={t}>
              <input id="staff-profile-timezone" name="timezone" value={draft.timezone} aria-invalid={Boolean(errors.timezone)} onChange={(event) => updateField("timezone", event.target.value)} />
            </StaffField>
          </div>
        </section>

        <footer className="admin-self-service-actions">
          <div>{errors.form && <p className="admin-error" role="alert">{errors.form}</p>}{saved && <p className="admin-success" role="status">{t("profile.saved")}</p>}</div>
          <Button type="submit" variant="primary" disabled={!dirty || saving}>{t(saving ? "profile.saving" : "profile.save")}</Button>
        </footer>
      </form>
    </section>
  );
}

function StaffField({ children, className = "", error, label, name, t }) {
  return (
    <label className={`admin-self-service-field ${className}`.trim()} htmlFor={`staff-profile-${name}`}>
      <span>{label}</span>{children}
      {error && <small className="admin-error">{t(`profile.validation.${error}`, { defaultValue: error })}</small>}
    </label>
  );
}

function AdminProfileSkeleton({ label }) {
  return <section className="admin-card admin-self-service admin-self-service--loading" aria-busy="true" aria-label={label}>
    <div className="admin-self-service-skeleton__title skeleton" />
    <div className="admin-self-service-skeleton__hero skeleton" />
    <div className="admin-self-service-skeleton__panel skeleton" />
    <div className="admin-self-service-skeleton__panel skeleton" />
  </section>;
}

function ProfileFact({ icon: Icon, label, value }) {
  return <div className="admin-profile-fact"><Icon aria-hidden="true" /><div><span>{label}</span><strong>{value}</strong></div></div>;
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
