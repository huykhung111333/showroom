import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getProductPresets } from "../adminApi";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

// Mirrors PRESET_CATEGORY_KEY in backend/src/routes/adminProductEditorRoutes.js —
// duplicated because backend and frontend are separate packages.
const PRESET_CATEGORY_KEY = {
  lighting: "lightingConfig",
  floor: "floorConfig",
  environment: "environmentConfig",
  camera_animation: "cameraConfig",
};

const CATEGORY_LABEL_KEY = {
  lighting: "presetPickerModal.categories.lighting",
  floor: "presetPickerModal.categories.floor",
  environment: "presetPickerModal.categories.environment",
  camera_animation: "presetPickerModal.categories.cameraAnimation",
};

export function PresetPickerModal({ category, adminApiKey, onClose }) {
  const { t } = useTranslation("editor");
  const label = CATEGORY_LABEL_KEY[category] ? t(CATEGORY_LABEL_KEY[category]) : category;
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const [state, setState] = useState({ status: "loading", presets: [] });
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getProductPresets(adminApiKey, category)
      .then((result) => {
        if (cancelled) return;
        setState({ status: "ready", presets: Array.isArray(result?.presets) ? result.presets : [] });
      })
      .catch(() => {
        if (cancelled) return;
        setState({ status: "error", presets: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [adminApiKey, category, reloadToken]);

  function retry() {
    setState({ status: "loading", presets: [] });
    setReloadToken((n) => n + 1);
  }

  function applyPreset(preset) {
    const configKey = PRESET_CATEGORY_KEY[preset.category] ?? preset.category;
    const current = draftConfig[configKey] && typeof draftConfig[configKey] === "object" ? draftConfig[configKey] : {};
    const config = preset.config && typeof preset.config === "object" ? preset.config : {};
    updateConfig({ [configKey]: { ...current, ...config } });
    onClose();
  }

  return (
    <div
      className="pe-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t("presetPickerModal.browsePresets")}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="pe-modal">
        <div className="pe-modal__header">
          <h2 className="pe-modal__title">{t("presetPickerModal.browseCategoryPresets", { category: label })}</h2>
          <button type="button" className="pe-modal__close" aria-label={t("presetPickerModal.close")} onClick={onClose}>x</button>
        </div>
        <div className="pe-modal__body">
          {state.status === "loading" && (
            <div className="pe-preset-grid">
              {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className="pe-preset-skeleton" />
              ))}
            </div>
          )}

          {state.status === "error" && (
            <div className="pe-preset-error">
              <span>{t("presetPickerModal.couldNotLoad")}</span>
              <button type="button" className="pe-btn pe-btn--sm" onClick={retry}>
                {t("retry")}
              </button>
            </div>
          )}

          {state.status === "ready" && state.presets.length === 0 && (
            <div className="pe-preset-notice" role="status">{t("presetPickerModal.noPresetsAvailable")}</div>
          )}

          {state.status === "ready" && state.presets.length > 0 && (
            <div className="pe-preset-grid">
              {state.presets.map((preset) => (
                <button key={preset.id} type="button" className="pe-preset-card" onClick={() => applyPreset(preset)}>
                  <div className="pe-preset-card__thumb" />
                  <div className="pe-preset-card__body">
                    <span className="pe-preset-card__name">{preset.name}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
