import { useEffect, useState } from "react";
import { getProductPresets, applyProductPreset } from "../adminApi";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function PresetPickerModal({ category, onClose, adminApiKey }) {
  const productId = useProductEditorStore((s) => s.productId);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const [presets, setPresets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [applying, setApplying] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getProductPresets(adminApiKey, category)
      .then((data) => { if (!cancelled) { setPresets(data.presets ?? []); setLoading(false); } })
      .catch((e) => { if (!cancelled) { setError(e.message); setLoading(false); } });
    return () => { cancelled = true; };
  }, [category, adminApiKey]);

  async function handleApply(preset, mergeMode = "replace") {
    if (applying) return;
    setApplying(preset.id);
    try {
      const data = await applyProductPreset(productId, preset.id, mergeMode, adminApiKey);
      if (data.configSnapshot) {
        const categoryKey = CATEGORY_CONFIG_KEY[category] ?? category;
        if (data.configSnapshot[categoryKey] !== undefined) {
          updateConfig({ [categoryKey]: data.configSnapshot[categoryKey] });
        }
      }
    } catch (e) {
      setError(e.message);
      setApplying(null);
      return;
    }
    setApplying(null);
    onClose();
  }

  return (
    <div className="pe-modal-overlay" role="dialog" aria-modal="true" aria-label="Browse presets" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pe-modal">
        <div className="pe-modal__header">
          <h2 className="pe-modal__title">Browse {CATEGORY_LABEL[category] ?? category} presets</h2>
          <button type="button" className="pe-modal__close" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <div className="pe-modal__body">
          {loading && <p className="pe-muted">Loading presets…</p>}
          {error && <p className="pe-error" role="alert">{error}</p>}
          {!loading && presets.length === 0 && !error && (
            <p className="pe-muted">No presets available for this category.</p>
          )}
          <div className="pe-preset-grid">
            {presets.map((preset) => (
              <div key={preset.id} className="pe-preset-card">
                {preset.thumbnailAssetId && (
                  <div className="pe-preset-card__thumb" />
                )}
                <div className="pe-preset-card__body">
                  <span className="pe-preset-card__name">{preset.name}</span>
                  <button
                    type="button"
                    className="pe-btn pe-btn--primary pe-btn--sm"
                    disabled={applying === preset.id}
                    onClick={() => handleApply(preset, "replace")}
                  >
                    {applying === preset.id ? "Applying…" : "Apply"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const CATEGORY_LABEL = {
  lighting: "Lighting",
  floor: "Floor",
  environment: "Environment",
  camera_animation: "Camera Animation",
};

const CATEGORY_CONFIG_KEY = {
  lighting: "lightingConfig",
  floor: "floorConfig",
  environment: "environmentConfig",
  camera_animation: "cameraConfig",
};
