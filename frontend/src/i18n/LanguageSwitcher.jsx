import { useTranslation } from "react-i18next";
import { SUPPORTED_LANGUAGES, writeStoredLanguage } from "./languages.js";

export function LanguageSwitcher({ className }) {
  const { t, i18n } = useTranslation("common");

  function handleChange(nextLanguage) {
    if (nextLanguage === i18n.language) return;
    i18n.changeLanguage(nextLanguage);
    writeStoredLanguage(nextLanguage, typeof localStorage !== "undefined" ? localStorage : undefined);
  }

  return (
    <div
      className={className ? `language-switcher ${className}` : "language-switcher"}
      aria-label={t("language.select")}
      data-testid="language-switcher"
      role="group"
    >
      {SUPPORTED_LANGUAGES.map((language) => (
        <button
          key={language.code}
          type="button"
          className={language.code === i18n.language ? "language-switcher__option is-active" : "language-switcher__option"}
          aria-pressed={language.code === i18n.language}
          title={language.nativeLabel}
          onClick={() => handleChange(language.code)}
        >
          {language.code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
