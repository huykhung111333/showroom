import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Monitor, MoonStar, Sun } from "lucide-react";
import {
  THEME_PREFERENCES,
  readStoredThemePreference,
  writeStoredThemePreference,
  resolveEffectiveTheme,
  applyEffectiveTheme,
} from "./theme.js";

const ICONS = { system: Monitor, light: Sun, dark: MoonStar };

export function ThemeSwitcher({ className }) {
  const { t } = useTranslation("common");
  const [preference, setPreference] = useState(() =>
    readStoredThemePreference(typeof localStorage !== "undefined" ? localStorage : undefined),
  );

  // Re-apply the effective theme whenever the preference changes, and — while
  // the preference is "system" — whenever the OS theme changes live, so a user
  // who never set an explicit override still sees their OS switch take effect
  // without a reload.
  useEffect(() => {
    const root = typeof document !== "undefined" ? document.documentElement : null;
    if (typeof window === "undefined" || !window.matchMedia) {
      applyEffectiveTheme(resolveEffectiveTheme(preference, false), root);
      return undefined;
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    applyEffectiveTheme(resolveEffectiveTheme(preference, media.matches), root);
    if (preference !== "system") return undefined;
    const handleChange = (event) => applyEffectiveTheme(resolveEffectiveTheme("system", event.matches), root);
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, [preference]);

  function handleChange(nextPreference) {
    if (nextPreference === preference) return;
    setPreference(nextPreference);
    writeStoredThemePreference(nextPreference, typeof localStorage !== "undefined" ? localStorage : undefined);
  }

  return (
    <div
      className={className ? `theme-switcher ${className}` : "theme-switcher"}
      aria-label={t("theme.select")}
      data-testid="theme-switcher"
      role="group"
    >
      {THEME_PREFERENCES.map((value) => {
        const Icon = ICONS[value];
        return (
          <button
            key={value}
            type="button"
            className={value === preference ? "theme-switcher__option is-active" : "theme-switcher__option"}
            aria-pressed={value === preference}
            aria-label={t(`theme.${value}`)}
            title={t(`theme.${value}`)}
            onClick={() => handleChange(value)}
          >
            <Icon size={14} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
