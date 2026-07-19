import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import { DEFAULT_LANGUAGE, FALLBACK_LANGUAGE, readStoredLanguage } from "./languages.js";
import enCommon from "./locales/en/common.json";
import enPublic from "./locales/en/public.json";
import enViewer from "./locales/en/viewer.json";
import enAdmin from "./locales/en/admin.json";
import enEditor from "./locales/en/editor.json";
import enShowroomEditor from "./locales/en/showroomEditor.json";
import enAccount from "./locales/en/account.json";
import viCommon from "./locales/vi/common.json";
import viPublic from "./locales/vi/public.json";
import viViewer from "./locales/vi/viewer.json";
import viAdmin from "./locales/vi/admin.json";
import viEditor from "./locales/vi/editor.json";
import viShowroomEditor from "./locales/vi/showroomEditor.json";
import viAccount from "./locales/vi/account.json";

const resources = {
  en: {
    common: enCommon,
    public: enPublic,
    viewer: enViewer,
    admin: enAdmin,
    editor: enEditor,
    showroomEditor: enShowroomEditor,
    account: enAccount,
  },
  vi: {
    common: viCommon,
    public: viPublic,
    viewer: viViewer,
    admin: viAdmin,
    editor: viEditor,
    showroomEditor: viShowroomEditor,
    account: viAccount,
  },
};

function syncDocumentLanguage(language) {
  if (typeof document !== "undefined") {
    document.documentElement.lang = language;
  }
}

const storage = typeof localStorage !== "undefined" ? localStorage : undefined;

i18next.use(initReactI18next).init({
  resources,
  lng: readStoredLanguage(storage) ?? DEFAULT_LANGUAGE,
  fallbackLng: FALLBACK_LANGUAGE,
  defaultNS: "common",
  interpolation: {
    escapeValue: false,
  },
});

syncDocumentLanguage(i18next.language);
i18next.on("languageChanged", syncDocumentLanguage);

export default i18next;
