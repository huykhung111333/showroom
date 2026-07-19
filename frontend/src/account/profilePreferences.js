const LOCALES = new Set(["vi", "en"]);
const THEMES = new Set(["system", "light", "dark"]);

export function buildProfileDraft(payload = {}) {
  const profile = payload.profile ?? {};
  return {
    displayName: String(payload.user?.displayName ?? ""),
    locale: LOCALES.has(profile.locale) ? profile.locale : "vi",
    theme: THEMES.has(profile.theme) ? profile.theme : "system",
    timezone: String(profile.timezone ?? "Asia/Ho_Chi_Minh"),
    isHistoryEnabled: profile.isHistoryEnabled !== false,
  };
}

export function validateProfileDraft(values = {}) {
  const errors = {};
  const displayName = String(values.displayName ?? "").trim();
  if (!displayName) errors.displayName = "displayNameRequired";
  else if (displayName.length > 200) errors.displayName = "displayNameLength";
  if (!LOCALES.has(values.locale)) errors.locale = "localeInvalid";
  if (!THEMES.has(values.theme)) errors.theme = "themeInvalid";
  if (!String(values.timezone ?? "").trim()) errors.timezone = "timezoneRequired";
  return errors;
}

export function normalizeProfileDraft(values = {}) {
  return {
    displayName: String(values.displayName ?? "").trim(),
    locale: values.locale,
    theme: values.theme,
    timezone: String(values.timezone ?? "").trim(),
    isHistoryEnabled: values.isHistoryEnabled !== false,
  };
}

export async function applyProfilePreferences(profile = {}, {
  i18n,
  root = typeof document !== "undefined" ? document.documentElement : null,
  matchMedia = typeof window !== "undefined" ? window.matchMedia.bind(window) : null,
} = {}) {
  if (LOCALES.has(profile.locale) && i18n?.language !== profile.locale) {
    await i18n.changeLanguage(profile.locale);
  }

  if (!root || !THEMES.has(profile.theme)) return;
  const prefersDark = matchMedia?.("(prefers-color-scheme: dark)")?.matches === true;
  const effectiveTheme = profile.theme === "system"
    ? (prefersDark ? "dark" : "light")
    : profile.theme;
  root.setAttribute("data-account-theme", effectiveTheme);
}

export function serverFieldErrors(error) {
  return Object.fromEntries(
    Object.entries(error?.details?.fieldErrors ?? {})
      .filter(([, messages]) => Array.isArray(messages) && messages[0])
      .map(([field, messages]) => [field, messages[0]]),
  );
}
