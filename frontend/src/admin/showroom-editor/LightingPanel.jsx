import { Bookmark, Copy, LayoutGrid, MousePointer2, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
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
  const { t } = useTranslation("showroomEditor");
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
    const name = presetName.trim() || t("lighting.presetDefaultName", { count: presets.length + 1 });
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
          <span>{t("lighting.global")}</span>
        </div>
        <div className="v2-compact-field-grid">
          <label className="v2-prop-group">
            <span>
              {t("lighting.ambient")}
              <InfoHint text={t("lighting.ambientHint")} />
            </span>
            <input
              type="number" step={0.05} min={0} max={3}
              value={ambientIntensity}
              onChange={(e) => onLighting({ ambientIntensity: Number(e.target.value) })}
            />
          </label>
          <label className="v2-prop-group">
            <span>
              {t("lighting.keyLight")}
              <InfoHint text={t("lighting.keyLightHint")} />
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
          {t("lighting.shadows")}
        </label>
        <div className="v2-lp-scale-row">
          <span className="v2-lp-scale-label">
            {t("lighting.ceilingScale")}
            <InfoHint text={t("lighting.ceilingScaleHint")} />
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
            {t("lighting.ceilingLights")}
            <InfoHint text={t("lighting.ceilingLightsHint")} />
          </span>
          <div className="v2-lp-header-actions">
            <small>{ceilingLights.length}/{MAX_CEILING_LIGHTS}</small>
            <button
              type="button"
              className="v2-lp-header-add is-panel"
              disabled={ceilingLights.length >= MAX_CEILING_LIGHTS}
              onClick={() => onAddLight(CEILING_LIGHT_TYPES.PANEL)}
              aria-label={t("lighting.addPanelLight")}
              title={t("lighting.addPanelLight")}
            >
              <Plus size={12} />
            </button>
            <button
              type="button"
              className="v2-lp-header-add is-spot"
              disabled={ceilingLights.length >= MAX_CEILING_LIGHTS}
              onClick={() => onAddLight(CEILING_LIGHT_TYPES.SPOT)}
              aria-label={t("lighting.addSpotlight")}
              title={t("lighting.addSpotlight")}
            >
              <Plus size={12} />
            </button>
          </div>
        </div>
        {ceilingLights.length === 0 && (
          <p className="v2-ceiling-empty">{t("lighting.addLightsHint")}</p>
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
            title={t("lighting.clickCeilingForPanel")}
          >
            <MousePointer2 size={13} /> {t("lighting.panelOnCeiling")}
          </button>
          <button
            type="button"
            className={`v2-toolbar-btn${placingOnSurface ? " v2-toolbar-btn--active" : ""}`}
            disabled={ceilingLights.length >= MAX_CEILING_LIGHTS}
            onClick={() => onPlaceOnSurface?.(CEILING_LIGHT_TYPES.SPOT)}
            title={t("lighting.clickCeilingForSpot")}
          >
            <MousePointer2 size={13} /> {t("lighting.spotOnCeiling")}
          </button>
        </div>
        {placingOnSurface && (
          <p className="v2-lp-warn" style={{ color: "#38bdf8", borderColor: "rgba(56,189,248,0.3)", background: "rgba(56,189,248,0.06)" }}>
            {t("lighting.clickCeilingSurfaceHint")}
          </p>
        )}
      </section>

      <section className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>
            {t("lighting.autoDistribute")}
            <InfoHint text={t("lighting.autoDistributeHint")} />
          </span>
        </div>
        <div className="v2-lp-auto-row">
          <label className="v2-prop-group">
            <span>{t("lighting.count")}</span>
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
            <span>{t("lighting.type")}</span>
            <select value={autoType} onChange={(e) => { setAutoType(e.target.value); setConfirmDistribute(false); }}>
              <option value={CEILING_LIGHT_TYPES.PANEL}>{t("lighting.panel")}</option>
              <option value={CEILING_LIGHT_TYPES.SPOT}>{t("lighting.spot")}</option>
            </select>
          </label>
        </div>
        {confirmDistribute && (
          <p className="v2-lp-warn">{t("lighting.confirmReplace", { count: ceilingLights.length })}</p>
        )}
        <button
          type="button"
          className={`v2-toolbar-btn v2-toolbar-btn--wide${confirmDistribute ? " v2-toolbar-btn--danger" : ""}`}
          onClick={handleDistribute}
        >
          <LayoutGrid size={13} /> {t("lighting.distributeLights", { count: autoCount, type: autoType === CEILING_LIGHT_TYPES.SPOT ? t("lighting.spot").toLowerCase() : t("lighting.panel").toLowerCase() })}
        </button>
      </section>

      <section className="v2-lp-section">
        <div className="v2-lp-section-header">
          <span>{t("lighting.presets")}</span>
        </div>
        <div className="v2-lp-preset-save">
          <input
            type="text"
            className="v2-lp-preset-input"
            placeholder={t("lighting.presetNamePlaceholder")}
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") handleSavePreset(); }}
          />
          <button type="button" className="v2-toolbar-btn" onClick={handleSavePreset}>
            <Bookmark size={13} /> {t("lighting.save")}
          </button>
        </div>
        {presets.length === 0 && (
          <p className="v2-ceiling-empty">{t("lighting.noSavedPresets")}</p>
        )}
        <div className="v2-lp-preset-list">
          {presets.map((preset) => (
            <div key={preset.id} className="v2-lp-preset-row">
              <button
                type="button"
                className="v2-lp-preset-name"
                title={t("lighting.loadPreset", { name: preset.name })}
                onClick={() => onLighting(preset.config)}
              >
                {preset.name}
              </button>
              <button
                type="button"
                className="v2-lp-light-action danger"
                title={t("lighting.deletePreset")}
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
  const { t } = useTranslation("showroomEditor");
  return (
    <div className={`v2-lp-light-row${selected ? " is-selected" : ""}${!light.enabled ? " is-disabled" : ""}`}>
      <button
        type="button"
        className="v2-lp-light-toggle"
        title={light.enabled ? t("lighting.disable") : t("lighting.enable")}
        onClick={onToggleEnabled}
      >
        <span
          className="v2-lp-light-dot"
          style={{ background: light.enabled ? light.color : "#4b5563" }}
        />
      </button>
      <button type="button" className="v2-lp-light-label" onClick={onSelect}>
        <span>{light.label}</span>
        <small>{light.type === CEILING_LIGHT_TYPES.SPOT ? t("lighting.spot") : t("lighting.panel")} · {light.intensity.toFixed(1)}</small>
      </button>
      <button
        type="button"
        className="v2-lp-light-action"
        title={t("lighting.duplicate")}
        disabled={!canDuplicate}
        onClick={onDuplicate}
      >
        <Copy size={12} />
      </button>
      <button
        type="button"
        className="v2-lp-light-action danger"
        title={t("lighting.delete")}
        onClick={onRemove}
      >
        <Trash2 size={12} />
      </button>
    </div>
  );
}

export function KelvinPicker({ color, onUpdate }) {
  const { t } = useTranslation("showroomEditor");
  return (
    <div className="v2-kelvin-row">
      <span className="v2-kelvin-label">{t("lighting.colorTemp")}</span>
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
