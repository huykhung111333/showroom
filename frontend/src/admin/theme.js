// Admin theme resolution/storage — mirrors the pure-module pattern in
// frontend/src/i18n/languages.js (storage injected, never touches globals
// directly, so it's unit-testable without a DOM).

export const THEME_STORAGE_KEY = "showroom.adminTheme";
export const DEFAULT_THEME_PREFERENCE = "system";

export const THEME_PREFERENCES = Object.freeze(["system", "light", "dark"]);

const PREFERENCE_SET = new Set(THEME_PREFERENCES);

export function isValidThemePreference(value) {
  return typeof value === "string" && PREFERENCE_SET.has(value);
}

export function readStoredThemePreference(storage) {
  if (!storage) return DEFAULT_THEME_PREFERENCE;
  let raw;
  try {
    raw = storage.getItem(THEME_STORAGE_KEY);
  } catch {
    return DEFAULT_THEME_PREFERENCE;
  }
  return isValidThemePreference(raw) ? raw : DEFAULT_THEME_PREFERENCE;
}

export function writeStoredThemePreference(preference, storage) {
  if (!storage || !isValidThemePreference(preference)) return;
  try {
    storage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // localStorage can throw (quota exceeded, private-mode restrictions); persistence is best-effort.
  }
}

// Resolves a stored preference to the theme that should actually render.
// `prefersDark` is the boolean result of matchMedia("(prefers-color-scheme:
// dark)").matches, injected by the caller so this stays a pure function.
export function resolveEffectiveTheme(preference, prefersDark) {
  if (preference === "light") return "light";
  if (preference === "dark") return "dark";
  return prefersDark ? "dark" : "light";
}

export function applyEffectiveTheme(effectiveTheme, root) {
  if (!root) return;
  root.setAttribute("data-admin-theme", effectiveTheme === "dark" ? "dark" : "light");
}

// Reads storage + the live media query and applies the result to `root`
// (defaults to document.documentElement). Called once synchronously before
// the admin shell renders, and again whenever the preference or the OS
// theme changes, so there is no flash of the wrong theme.
export function initAdminTheme({
  storage = typeof window !== "undefined" ? window.localStorage : null,
  root = typeof document !== "undefined" ? document.documentElement : null,
  matchMedia = typeof window !== "undefined" ? window.matchMedia.bind(window) : null,
} = {}) {
  const preference = readStoredThemePreference(storage);
  const prefersDark = matchMedia ? matchMedia("(prefers-color-scheme: dark)").matches : false;
  const effective = resolveEffectiveTheme(preference, prefersDark);
  applyEffectiveTheme(effective, root);
  return { preference, effective };
}
