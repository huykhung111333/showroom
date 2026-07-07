import { useTranslation } from "react-i18next";
import { SUPPORTED_LANGUAGES, writeStoredLanguage } from "./languages.js";

export function LanguageSwitcher({ className }) {
  const { t, i18n } = useTranslation("common");

  function handleChange(event) {
    const nextLanguage = event.target.value;
    i18n.changeLanguage(nextLanguage);
    writeStoredLanguage(nextLanguage, typeof localStorage !== "undefined" ? localStorage : undefined);
  }

  return (
    <select
      className={className ? `language-switcher ${className}` : "language-switcher"}
      aria-label={t("language.select")}
      data-testid="language-switcher"
      value={i18n.language}
      onChange={handleChange}
    >
      {SUPPORTED_LANGUAGES.map((language) => (
        <option key={language.code} value={language.code}>
          {language.nativeLabel}
        </option>
      ))}
    </select>
  );
}
