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
  { value: "orbit", label: "Orbit (360°)" },
  { value: "turntable", label: "Turntable" },
  { value: "cinematic", label: "Cinematic" },
];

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
  const intro = draftConfig.introConfig ?? {};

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
        <label className="pe-label">
          <span>View mode</span>
          <select
            value={draftConfig.viewMode ?? "orbit"}
            onChange={(e) => updateConfig({ viewMode: e.target.value })}
          >
            {VIEW_MODES.map((m) => (
              <option key={m.value} value={m.value}>{m.label}</option>
            ))}
          </select>
        </label>
      </section>

      {/* Intro */}
      <section className="pe-panel">
        <h3 className="pe-panel-title">Intro Animation</h3>
        <label className="pe-label pe-label--inline">
          <input
            type="checkbox"
            checked={intro.enabled === true}
            onChange={(e) => updateSection("introConfig", { enabled: e.target.checked })}
          />
          <span>Enable intro animation</span>
        </label>
        {intro.enabled && (
          <>
            <label className="pe-label">
              <span>Duration (ms)</span>
              <input
                type="number"
                min="500" max="5000" step="100"
                value={intro.durationMs ?? 1500}
                onChange={(e) => updateSection("introConfig", { durationMs: parseInt(e.target.value, 10) })}
              />
            </label>
            <label className="pe-label">
              <span>Start distance multiplier</span>
              <input
                type="range"
                min="1" max="5" step="0.1"
                value={intro.startDistanceMultiplier ?? 2.5}
                onChange={(e) => updateSection("introConfig", { startDistanceMultiplier: parseFloat(e.target.value) })}
              />
            </label>
          </>
        )}
      </section>

    </div>
  );
}
