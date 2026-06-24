import { useState } from "react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { PresetPickerModal } from "./PresetPickerModal";

const ENVIRONMENT_PRESETS = [
  { value: "", label: "None" },
  { value: "studio", label: "Studio" },
  { value: "sunset", label: "Sunset" },
  { value: "dawn", label: "Dawn" },
  { value: "night", label: "Night" },
  { value: "forest", label: "Forest" },
  { value: "apartment", label: "Apartment" },
  { value: "lobby", label: "Lobby" },
  { value: "warehouse", label: "Warehouse" },
  { value: "city", label: "City" },
];

const VIEW_MODES = [
  { value: "orbit",      label: "Orbit",      desc: "Free 360° rotation" },
  { value: "showcase",   label: "Showcase",   desc: "Full sphere, blur background" },
];

const DEFAULT_MIN_ZOOM = 0.5;
const DEFAULT_MAX_ZOOM = 50;
const MIN_ZOOM_LIMIT = 0.1;
const MAX_ZOOM_LIMIT = 100;
const ZOOM_GAP = 0.1;

export function SettingsPanel({ adminApiKey }) {
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const [presetModal, setPresetModal] = useState(null);

  function updateSection(section, patch) {
    updateConfig({ [section]: { ...(draftConfig[section] ?? {}), ...patch } });
  }

  const env = draftConfig.environmentConfig ?? {};
  const floor = draftConfig.floorConfig ?? {};
  const lighting = draftConfig.lightingConfig ?? {};
  const camera = draftConfig.cameraConfig ?? {};
  const minZoom = normalizeZoom(camera.minDistance, DEFAULT_MIN_ZOOM);
  const maxZoom = normalizeZoom(camera.maxDistance, DEFAULT_MAX_ZOOM);

  function updateZoomLimit(key, rawValue) {
    const value = normalizeZoom(rawValue, key === "minDistance" ? DEFAULT_MIN_ZOOM : DEFAULT_MAX_ZOOM);
    if (key === "minDistance") {
      const nextMin = clamp(value, MIN_ZOOM_LIMIT, Math.max(MIN_ZOOM_LIMIT, maxZoom - ZOOM_GAP));
      const nextMax = Math.max(maxZoom, nextMin + ZOOM_GAP);
      updateSection("cameraConfig", { minDistance: roundZoom(nextMin), maxDistance: roundZoom(nextMax) });
      return;
    }

    const nextMax = clamp(value, Math.min(MAX_ZOOM_LIMIT, minZoom + ZOOM_GAP), MAX_ZOOM_LIMIT);
    const nextMin = Math.min(minZoom, nextMax - ZOOM_GAP);
    updateSection("cameraConfig", { minDistance: roundZoom(nextMin), maxDistance: roundZoom(nextMax) });
  }

  return (
    <div className="pe-settings-panel">
      {presetModal && (
        <PresetPickerModal
          category={presetModal}
          adminApiKey={adminApiKey}
          onClose={() => setPresetModal(null)}
        />
      )}

      {/* Environment */}
      <section className="pe-panel">
        <h3 className="pe-panel-title">Environment</h3>
        <label className="pe-label">
          <span>HDR Preset</span>
          <select
            value={env.id ?? ""}
            onChange={(e) => updateSection("environmentConfig", { id: e.target.value || null })}
          >
            {ENVIRONMENT_PRESETS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </label>
        <label className="pe-label pe-label--inline">
          <input
            type="checkbox"
            checked={env.showBackground !== false}
            onChange={(e) => updateSection("environmentConfig", { showBackground: e.target.checked })}
          />
          <span>Show background</span>
        </label>
      </section>

      {/* Floor */}
      <section className="pe-panel">
        <div className="pe-panel-header">
          <h3 className="pe-panel-title">Floor</h3>
          <button type="button" className="pe-btn pe-btn--link" onClick={() => setPresetModal("floor")}>Browse presets</button>
        </div>
        <label className="pe-label pe-label--inline">
          <input
            type="checkbox"
            checked={floor.visible !== false}
            onChange={(e) => updateSection("floorConfig", { visible: e.target.checked })}
          />
          <span>Show floor</span>
        </label>
        {floor.visible !== false && (
          <>
            <label className="pe-label">
              <span>Floor color</span>
              <div className="pe-color-row">
                <input
                  type="color"
                  value={floor.color ?? "#0f1117"}
                  onChange={(e) => updateSection("floorConfig", { color: e.target.value })}
                />
                <code>{floor.color ?? "#0f1117"}</code>
              </div>
            </label>
            <label className="pe-label pe-label--inline">
              <input
                type="checkbox"
                checked={floor.showGrid !== false}
                onChange={(e) => updateSection("floorConfig", { showGrid: e.target.checked })}
              />
              <span>Show grid</span>
            </label>
          </>
        )}
      </section>

      {/* Lighting */}
      <section className="pe-panel">
        <div className="pe-panel-header">
          <h3 className="pe-panel-title">Lighting</h3>
          <button type="button" className="pe-btn pe-btn--link" onClick={() => setPresetModal("lighting")}>Browse presets</button>
        </div>
        <label className="pe-label">
          <span>Ambient intensity ({((lighting.ambientIntensity ?? 0.6) * 100).toFixed(0)}%)</span>
          <input
            type="range"
            min="0" max="2" step="0.05"
            value={lighting.ambientIntensity ?? 0.6}
            onChange={(e) => updateSection("lightingConfig", { ambientIntensity: parseFloat(e.target.value) })}
          />
        </label>
        <label className="pe-label">
          <span>Key light intensity ({((lighting.dirIntensity ?? 1.0) * 100).toFixed(0)}%)</span>
          <input
            type="range"
            min="0" max="3" step="0.05"
            value={lighting.dirIntensity ?? 1.0}
            onChange={(e) => updateSection("lightingConfig", { dirIntensity: parseFloat(e.target.value) })}
          />
        </label>
        <label className="pe-label pe-label--inline">
          <input
            type="checkbox"
            checked={lighting.shadowEnabled !== false}
            onChange={(e) => updateSection("lightingConfig", { shadowEnabled: e.target.checked })}
          />
          <span>Cast shadows</span>
        </label>
      </section>

      {/* Camera */}
      <section className="pe-panel">
        <h3 className="pe-panel-title">Camera</h3>
        <label className="pe-label">
          <span>Field of view ({camera.fov ?? 45}°)</span>
          <input
            type="range"
            min="20" max="90" step="1"
            value={camera.fov ?? 45}
            onChange={(e) => updateSection("cameraConfig", { fov: parseInt(e.target.value, 10) })}
          />
        </label>
        <div className="pe-camera-zoom-limits">
          <label className="pe-range-field">
            <span>Min zoom distance<strong>{minZoom.toFixed(1)}</strong></span>
            <input
              type="range"
              min={MIN_ZOOM_LIMIT}
              max={Math.max(MIN_ZOOM_LIMIT, maxZoom - ZOOM_GAP)}
              step="0.1"
              value={minZoom}
              onChange={(e) => updateZoomLimit("minDistance", e.target.value)}
            />
          </label>
          <label className="pe-range-field">
            <span>Max zoom distance<strong>{maxZoom.toFixed(1)}</strong></span>
            <input
              type="range"
              min={Math.min(MAX_ZOOM_LIMIT, minZoom + ZOOM_GAP)}
              max={MAX_ZOOM_LIMIT}
              step="0.5"
              value={maxZoom}
              onChange={(e) => updateZoomLimit("maxDistance", e.target.value)}
            />
          </label>
          <div className="pe-zoom-number-row">
            <label>
              <span>Min</span>
              <input
                type="number"
                min={MIN_ZOOM_LIMIT}
                max={Math.max(MIN_ZOOM_LIMIT, maxZoom - ZOOM_GAP)}
                step="0.1"
                value={minZoom}
                onChange={(e) => updateZoomLimit("minDistance", e.target.value)}
              />
            </label>
            <label>
              <span>Max</span>
              <input
                type="number"
                min={Math.min(MAX_ZOOM_LIMIT, minZoom + ZOOM_GAP)}
                max={MAX_ZOOM_LIMIT}
                step="0.5"
                value={maxZoom}
                onChange={(e) => updateZoomLimit("maxDistance", e.target.value)}
              />
            </label>
          </div>
        </div>
        <div className="pe-field-group">
          <span className="pe-field-label">Default view mode</span>
          <div className="pe-radio-group">
            {VIEW_MODES.map((m) => (
              <label key={m.value} className={`pe-radio-option${(draftConfig.viewMode ?? "orbit") === m.value ? " pe-radio-option--active" : ""}`}>
                <input
                  type="radio"
                  name="viewMode"
                  value={m.value}
                  checked={(draftConfig.viewMode ?? "orbit") === m.value}
                  onChange={() => updateConfig({ viewMode: m.value })}
                />
                <span className="pe-radio-title">{m.label}</span>
                <span className="pe-radio-desc">{m.desc}</span>
              </label>
            ))}
          </div>
        </div>
      </section>

    </div>
  );
}

function normalizeZoom(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundZoom(value) {
  return Number(value.toFixed(2));
}
