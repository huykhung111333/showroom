import { Bookmark, Copy, LayoutGrid, MousePointer2, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { InfoHint } from "../AdminCommon";
import {
  CEILING_LIGHT_TYPES,
  MAX_CEILING_LIGHTS,
  kelvinToHex,
} from "../../showroom-v2/ceilingLights";

const KELVIN_PRESETS = [
  { label: "2.7K", value: 2700 },
  { label: "3K", value: 3000 },
  { label: "4K", value: 4000 },
  { label: "5K", value: 5000 },
  { label: "6.5K", value: 6500 },
];

const PRESET_KEY = "showroom-lighting-presets";

function readPresets() {
  try {
    const parsed = JSON.parse(localStorage.getItem(PRESET_KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function writePresets(presets) {
  try { localStorage.setItem(PRESET_KEY, JSON.stringify(presets)); }
  catch { /* localStorage may be unavailable or full; preset save is best-effort */ }
}

export function LightingPanel({
  ceilingLights,
  lightingConfig,
  selectedLightId,
  onLighting,
  onAddLight,
  onSelectLight,
  onUpdateLight,
  onRemoveLight,
  onDuplicateLight,
  onAutoDistribute,
  onPlaceOnSurface,
  placingOnSurface,
}) {
  const [autoCount, setAutoCount] = useState(4);
  const [autoType, setAutoType] = useState(CEILING_LIGHT_TYPES.PANEL);
  const [presetName, setPresetName] = useState("");
  const [presets, setPresets] = useState(readPresets);
  const [confirmDistribute, setConfirmDistribute] = useState(false);

  const ambientIntensity = lightingConfig?.ambientIntensity ?? 0.8;
  const dirIntensity = lightingConfig?.dirIntensity ?? 1.2;
  const shadowEnabled = lightingConfig?.shadowEnabled !== false;
  const ceilingIntensityScale = lightingConfig?.ceilingIntensityScale ?? 1;

  function handleDistribute() {
    if (ceilingLights.length > 0 && !confirmDistribute) {
      setConfirmDistribute(true);
      return;
    }
    setConfirmDistribute(false);
    onAutoDistribute(autoCount, autoType);
  }

  function handleSavePreset() {
    const name = presetName.trim() || `Preset ${presets.length + 1}`;
    const next = [
      ...presets,
      { id: `preset-${Date.now()}`, name, config: { ...lightingConfig }, savedAt: new Date().toISOString() },
    ];
    setPresets(next);
    writePresets(next);
    setPresetName("");
  }

  function handleDeletePreset(id) {
    const next = presets.filter((p) => p.id !== id);
    setPresets(next);
    writePresets(next);
  }

  return (
    <div className="v2-lighting-panel">
      <section className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>Global</span>
        </div>
        <div className="v2-compact-field-grid">
          <label className="v2-prop-group">
            <span>
              Ambient
              <InfoHint text="A flat, even glow with no direction and no shadows, applied to the whole room. Raises the overall brightness so nothing goes pitch black. Higher values wash out contrast; 0 lets shadows go fully dark." />
            </span>
            <input
              type="number" step={0.05} min={0} max={3}
              value={ambientIntensity}
              onChange={(e) => onLighting({ ambientIntensity: Number(e.target.value) })}
            />
          </label>
          <label className="v2-prop-group">
            <span>
              Key light
              <InfoHint text="The room's main directional light, like sunlight through a window — it comes from one angle and casts shadows, giving products visible highlights and depth. Combine with Ambient for overall brightness and Ceiling Lights for local highlights." />
            </span>
            <input
              type="number" step={0.05} min={0} max={3}
              value={dirIntensity}
              onChange={(e) => onLighting({ dirIntensity: Number(e.target.value) })}
            />
          </label>
        </div>
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            checked={shadowEnabled}
            onChange={(e) => onLighting({ shadowEnabled: e.target.checked })}
          />
          Shadows
        </label>
        <div className="v2-lp-scale-row">
          <span className="v2-lp-scale-label">
            Ceiling scale
            <InfoHint text="A single multiplier applied on top of every ceiling light's own Intensity value — use it to brighten/dim all ceiling lights together without editing each one. 1.00× = each light's individual intensity, unchanged." />
          </span>
          <input
            type="range" min={0} max={3} step={0.05}
            value={ceilingIntensityScale}
            className="v2-lp-scale-slider"
            onChange={(e) => onLighting({ ceilingIntensityScale: Number(e.target.value) })}
          />
          <span className="v2-lp-scale-value">{ceilingIntensityScale.toFixed(2)}×</span>
        </div>
      </section>

      <section className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>
            Ceiling Lights
            <InfoHint text="Invisible light sources only — visitors see their lighting effect on the room, never a visible panel or fixture. The marker shown here is an editor-only helper." />
          </span>
          <div className="v2-lp-header-actions">
            <small>{ceilingLights.length}/{MAX_CEILING_LIGHTS}</small>
            <button
              type="button"
              className="v2-lp-header-add is-panel"
              disabled={ceilingLights.length >= MAX_CEILING_LIGHTS}
              onClick={() => onAddLight(CEILING_LIGHT_TYPES.PANEL)}
              aria-label="Add panel light at view center"
              title="Add panel light at view center"
            >
              <Plus size={12} />
            </button>
            <button
              type="button"
              className="v2-lp-header-add is-spot"
              disabled={ceilingLights.length >= MAX_CEILING_LIGHTS}
              onClick={() => onAddLight(CEILING_LIGHT_TYPES.SPOT)}
              aria-label="Add spotlight at view center"
              title="Add spotlight at view center"
            >
              <Plus size={12} />
            </button>
          </div>
        </div>
        {ceilingLights.length === 0 && (
          <p className="v2-ceiling-empty">Add panel lights or spotlights above the scene.</p>
        )}
        <div className="v2-lp-light-list">
          {ceilingLights.map((light) => (
            <LightRow
              key={light.id}
              light={light}
              selected={light.id === selectedLightId}
              canDuplicate={ceilingLights.length < MAX_CEILING_LIGHTS}
              onSelect={() => onSelectLight(light.id)}
              onToggleEnabled={() => onUpdateLight(light.id, { enabled: !light.enabled })}
              onDuplicate={() => onDuplicateLight(light.id)}
              onRemove={() => onRemoveLight(light.id)}
            />
          ))}
        </div>
        <div className="v2-light-actions">
          <button
            type="button"
            className={`v2-toolbar-btn${placingOnSurface ? " v2-toolbar-btn--active" : ""}`}
            disabled={ceilingLights.length >= MAX_CEILING_LIGHTS}
            onClick={() => onPlaceOnSurface?.(CEILING_LIGHT_TYPES.PANEL)}
            title="Click on ceiling surface to place panel light"
          >
            <MousePointer2 size={13} /> Panel on ceiling
          </button>
          <button
            type="button"
            className={`v2-toolbar-btn${placingOnSurface ? " v2-toolbar-btn--active" : ""}`}
            disabled={ceilingLights.length >= MAX_CEILING_LIGHTS}
            onClick={() => onPlaceOnSurface?.(CEILING_LIGHT_TYPES.SPOT)}
            title="Click on ceiling surface to place spotlight"
          >
            <MousePointer2 size={13} /> Spot on ceiling
          </button>
        </div>
        {placingOnSurface && (
          <p className="v2-lp-warn" style={{ color: "#38bdf8", borderColor: "rgba(56,189,248,0.3)", background: "rgba(56,189,248,0.06)" }}>
            Click on a ceiling surface in the viewport · Esc to cancel
          </p>
        )}
      </section>

      <section className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>
            Auto-distribute
            <InfoHint text="Fills the ceiling with an evenly spaced grid of lights, replacing any lights you already have." />
          </span>
        </div>
        <div className="v2-lp-auto-row">
          <label className="v2-prop-group">
            <span>Count</span>
            <input
              type="number" min={1} max={MAX_CEILING_LIGHTS}
              value={autoCount}
              onChange={(e) => {
                setAutoCount(Math.max(1, Math.min(MAX_CEILING_LIGHTS, Number(e.target.value))));
                setConfirmDistribute(false);
              }}
            />
          </label>
          <label className="v2-prop-group">
            <span>Type</span>
            <select value={autoType} onChange={(e) => { setAutoType(e.target.value); setConfirmDistribute(false); }}>
              <option value={CEILING_LIGHT_TYPES.PANEL}>Panel</option>
              <option value={CEILING_LIGHT_TYPES.SPOT}>Spot</option>
            </select>
          </label>
        </div>
        {confirmDistribute && (
          <p className="v2-lp-warn">This will replace {ceilingLights.length} existing light{ceilingLights.length !== 1 ? "s" : ""}. Click again to confirm.</p>
        )}
        <button
          type="button"
          className={`v2-toolbar-btn v2-toolbar-btn--wide${confirmDistribute ? " v2-toolbar-btn--danger" : ""}`}
          onClick={handleDistribute}
        >
          <LayoutGrid size={13} /> Distribute {autoCount} {autoType === CEILING_LIGHT_TYPES.SPOT ? "spot" : "panel"} light{autoCount !== 1 ? "s" : ""}
        </button>
      </section>

      <section className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>Presets</span>
        </div>
        <div className="v2-lp-preset-save">
          <input
            type="text"
            className="v2-lp-preset-input"
            placeholder="Preset name..."
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleSavePreset(); }}
          />
          <button type="button" className="v2-toolbar-btn" onClick={handleSavePreset}>
            <Bookmark size={13} /> Save
          </button>
        </div>
        {presets.length === 0 && (
          <p className="v2-ceiling-empty">No saved presets yet.</p>
        )}
        <div className="v2-lp-preset-list">
          {presets.map((preset) => (
            <div key={preset.id} className="v2-lp-preset-row">
              <button
                type="button"
                className="v2-lp-preset-name"
                title={`Load "${preset.name}"`}
                onClick={() => onLighting(preset.config)}
              >
                {preset.name}
              </button>
              <button
                type="button"
                className="v2-lp-light-action danger"
                title="Delete preset"
                onClick={() => handleDeletePreset(preset.id)}
              >
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function LightRow({ canDuplicate, light, selected, onSelect, onToggleEnabled, onDuplicate, onRemove }) {
  return (
    <div className={`v2-lp-light-row${selected ? " is-selected" : ""}${!light.enabled ? " is-disabled" : ""}`}>
      <button
        type="button"
        className="v2-lp-light-toggle"
        title={light.enabled ? "Disable" : "Enable"}
        onClick={onToggleEnabled}
      >
        <span
          className="v2-lp-light-dot"
          style={{ background: light.enabled ? light.color : "#4b5563" }}
        />
      </button>
      <button type="button" className="v2-lp-light-label" onClick={onSelect}>
        <span>{light.label}</span>
        <small>{light.type === CEILING_LIGHT_TYPES.SPOT ? "Spot" : "Panel"} · {light.intensity.toFixed(1)}</small>
      </button>
      <button
        type="button"
        className="v2-lp-light-action"
        title="Duplicate"
        disabled={!canDuplicate}
        onClick={onDuplicate}
      >
        <Copy size={12} />
      </button>
      <button
        type="button"
        className="v2-lp-light-action danger"
        title="Delete"
        onClick={onRemove}
      >
        <Trash2 size={12} />
      </button>
    </div>
  );
}

export function KelvinPicker({ color, onUpdate }) {
  return (
    <div className="v2-kelvin-row">
      <span className="v2-kelvin-label">Color temp</span>
      <div className="v2-kelvin-presets">
        {KELVIN_PRESETS.map(({ label, value }) => {
          const hex = kelvinToHex(value);
          return (
            <button
              key={value}
              type="button"
              className={`v2-kelvin-chip${hex === color ? " is-selected" : ""}`}
              style={{ background: hex }}
              title={`${value}K`}
              onClick={() => onUpdate({ color: hex })}
            >
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
