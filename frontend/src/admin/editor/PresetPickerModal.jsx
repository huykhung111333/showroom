import { useEffect, useState } from "react";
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

const CATEGORY_LABEL = {
  lighting: "Lighting",
  floor: "Floor",
  environment: "Environment",
  camera_animation: "Camera Animation",
};

export function PresetPickerModal({ category, adminApiKey, onClose }) {
  const label = CATEGORY_LABEL[category] ?? category;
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
      aria-label="Browse presets"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="pe-modal">
        <div className="pe-modal__header">
          <h2 className="pe-modal__title">Browse {label} presets</h2>
          <button type="button" className="pe-modal__close" aria-label="Close" onClick={onClose}>x</button>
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
              <span>Could not load presets.</span>
              <button type="button" className="pe-btn pe-btn--sm" onClick={retry}>
                Retry
              </button>
            </div>
          )}

          {state.status === "ready" && state.presets.length === 0 && (
            <div className="pe-preset-notice" role="status">No presets available.</div>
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
