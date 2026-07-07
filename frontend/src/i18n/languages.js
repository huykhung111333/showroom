export const DEFAULT_LANGUAGE = "vi";
export const FALLBACK_LANGUAGE = "en";

export const SUPPORTED_LANGUAGES = Object.freeze([
  { code: "vi", label: "Tieng Viet", nativeLabel: "Tiếng Việt" },
  { code: "en", label: "English", nativeLabel: "English" },
]);

export const LANGUAGE_STORAGE_KEY = "showroom.language";

const SUPPORTED_CODES = new Set(SUPPORTED_LANGUAGES.map((entry) => entry.code));

export function isValidLanguage(value) {
  return typeof value === "string" && SUPPORTED_CODES.has(value);
}

export function readStoredLanguage(storage) {
  if (!storage) return DEFAULT_LANGUAGE;
  let raw;
  try {
    raw = storage.getItem(LANGUAGE_STORAGE_KEY);
  } catch {
    return DEFAULT_LANGUAGE;
  }
  return isValidLanguage(raw) ? raw : DEFAULT_LANGUAGE;
}

export function writeStoredLanguage(language, storage) {
  if (!storage || !isValidLanguage(language)) return;
  try {
    storage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // localStorage can throw (quota exceeded, private-mode restrictions); persistence is best-effort.
  }
}
