import { Bookmark, ChevronDown, Copy, LayoutGrid, MousePointer2, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InfoHint } from "../AdminCommon";
import { VectorField } from "./InspectorFields";
import { useDebouncedCommit } from "./useDebouncedCommit";
import {
  DEFAULT_AMBIENT_GROUND_COLOR,
  DEFAULT_AMBIENT_INTENSITY,
  DEFAULT_AMBIENT_SKY_COLOR,
  DEFAULT_DIR_INTENSITY,
  DEFAULT_FILL_LIGHT_COLOR,
  DEFAULT_FILL_LIGHT_INTENSITY,
  DEFAULT_FILL_LIGHT_POSITION,
  DEFAULT_KEY_LIGHT_COLOR,
  DEFAULT_KEY_LIGHT_POSITION,
  DEFAULT_STUDIO_ENVIRONMENT_INTENSITY,
  RENDERER_EXPOSURE,
} from "../../canvas/sceneRenderDefaults";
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
  canAutoDistribute = true,
  isLegacyLighting,
  lightingConfig,
  previewModernLighting,
  selectedLightId,
  onLighting,
  onApplyModernLighting,
  onAttachAllToCeiling,
  onCancelModernLightingPreview,
  onPreviewModernLighting,
  onAddLight,
  onSelectLight,
  onUpdateLight,
  onRemoveLight,
  onDuplicateLight,
  onAutoDistribute,
  onCancelAutoDistribute = () => {},
  onPreviewAutoDistribute = () => {},
  distributionPreviewActive = false,
  onPlaceOnSurface,
  placingOnSurface,
}) {
  const { t } = useTranslation("showroomEditor");
  const [autoCount, setAutoCount] = useState(4);
  const [autoType, setAutoType] = useState(CEILING_LIGHT_TYPES.PANEL);
  const [presetName, setPresetName] = useState("");
  const [presets, setPresets] = useState(readPresets);
  const [confirmDistribute, setConfirmDistribute] = useState(false);
  const [openSection, setOpenSection] = useState("ceiling");
  const [openBaseLight, setOpenBaseLight] = useState("ambient");

  const ambientEnabled = lightingConfig?.ambientEnabled !== false;
  const ambientIntensity = lightingConfig?.ambientIntensity ?? DEFAULT_AMBIENT_INTENSITY;
  const ambientSkyColor = lightingConfig?.ambientSkyColor ?? DEFAULT_AMBIENT_SKY_COLOR;
  const ambientGroundColor = lightingConfig?.ambientGroundColor ?? DEFAULT_AMBIENT_GROUND_COLOR;

  const dirEnabled = lightingConfig?.dirEnabled !== false;
  const dirIntensity = lightingConfig?.dirIntensity ?? DEFAULT_DIR_INTENSITY;
  const dirColor = lightingConfig?.dirColor ?? DEFAULT_KEY_LIGHT_COLOR;
  const dirPosition = lightingConfig?.dirPosition ?? DEFAULT_KEY_LIGHT_POSITION;

  const fillEnabled = lightingConfig?.fillEnabled !== false;
  const fillIntensity = lightingConfig?.fillIntensity ?? DEFAULT_FILL_LIGHT_INTENSITY;
  const fillColor = lightingConfig?.fillColor ?? DEFAULT_FILL_LIGHT_COLOR;
  const fillPosition = lightingConfig?.fillPosition ?? DEFAULT_FILL_LIGHT_POSITION;

  const shadowEnabled = lightingConfig?.shadowEnabled !== false;
  const exposure = lightingConfig?.exposure ?? RENDERER_EXPOSURE;
  const studioEnvironmentIntensity = lightingConfig?.studioEnvironmentIntensity ?? DEFAULT_STUDIO_ENVIRONMENT_INTENSITY;
  const ceilingIntensityScale = lightingConfig?.ceilingIntensityScale ?? 1;
  const [ceilingScaleDraft, handleCeilingScaleChange] = useDebouncedCommit(
    ceilingIntensityScale,
    (value) => onLighting({ ceilingIntensityScale: value }),
  );

  function handleDistribute() {
    if (!confirmDistribute && !distributionPreviewActive) {
      setConfirmDistribute(true);
      onPreviewAutoDistribute(autoCount, autoType);
      return;
    }
    setConfirmDistribute(false);
    onAutoDistribute(autoCount, autoType);
  }

  function cancelDistributionPreview() {
    setConfirmDistribute(false);
    onCancelAutoDistribute();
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

  function handleSectionToggle(section, nextOpen) {
    setOpenSection((current) => (
      nextOpen ? section : current === section ? null : current
    ));
  }

  function handleBaseLightToggle(light, nextOpen) {
    setOpenBaseLight((current) => (
      nextOpen ? light : current === light ? null : current
    ));
  }

  return (
    <div className="v2-lighting-panel">
      {isLegacyLighting && (
        <section className="v2-lighting-legacy-banner" aria-live="polite">
          <strong>{t("lighting.legacyTitle")}</strong>
          <p>{previewModernLighting ? t("lighting.modernPreviewDescription") : t("lighting.legacyDescription")}</p>
          <div className="v2-lighting-legacy-banner__actions">
            {previewModernLighting ? (
              <button type="button" className="v2-toolbar-btn" onClick={onCancelModernLightingPreview}>
                {t("lighting.cancelPreview")}
              </button>
            ) : (
              <button type="button" className="v2-toolbar-btn" onClick={onPreviewModernLighting}>
                {t("lighting.previewModern")}
              </button>
            )}
            <button type="button" className="v2-toolbar-btn v2-toolbar-btn--active" onClick={onApplyModernLighting}>
              {t("lighting.applyModern")}
            </button>
          </div>
        </section>
      )}
      <fieldset
        className="v2-lighting-modern-controls"
        disabled={isLegacyLighting && !previewModernLighting}
      >
      <LightingDisclosure
        open={openSection === "base"}
        onOpenChange={(nextOpen) => handleSectionToggle("base", nextOpen)}
        title={t("lighting.baseLighting")}
        summary={t("lighting.baseLightingSummary", {
          count: [ambientEnabled, dirEnabled, fillEnabled].filter(Boolean).length,
        })}
        flush
      >
      <LightingSubsection
        open={openBaseLight === "ambient"}
        onOpenChange={(nextOpen) => handleBaseLightToggle("ambient", nextOpen)}
        title={t("lighting.ambient")}
        summary={ambientEnabled ? Number(ambientIntensity).toFixed(2) : t("lighting.sourceOff")}
      >
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            checked={ambientEnabled}
            onChange={(e) => onLighting({ ambientEnabled: e.target.checked })}
          />
          {t("lighting.enabled")}
        </label>
        <div className="v2-compact-field-grid">
          <label className="v2-prop-group">
            <span>{t("lighting.intensity")}</span>
            <input
              type="number" step={0.05} min={0} max={3}
              disabled={!ambientEnabled}
              value={ambientIntensity}
              onChange={(e) => onLighting({ ambientIntensity: Number(e.target.value) })}
            />
          </label>
          <label className="v2-prop-group v2-color-row">
            <span>{t("lighting.skyColor")}</span>
            <input
              type="color"
              disabled={!ambientEnabled}
              value={ambientSkyColor}
              onChange={(e) => onLighting({ ambientSkyColor: e.target.value })}
            />
          </label>
          <label className="v2-prop-group v2-color-row">
            <span>{t("lighting.groundColor")}</span>
            <input
              type="color"
              disabled={!ambientEnabled}
              value={ambientGroundColor}
              onChange={(e) => onLighting({ ambientGroundColor: e.target.value })}
            />
          </label>
        </div>
      </LightingSubsection>

      <LightingSubsection
        open={openBaseLight === "key"}
        onOpenChange={(nextOpen) => handleBaseLightToggle("key", nextOpen)}
        title={t("lighting.keyLight")}
        summary={dirEnabled ? Number(dirIntensity).toFixed(2) : t("lighting.sourceOff")}
      >
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            checked={dirEnabled}
            onChange={(e) => onLighting({ dirEnabled: e.target.checked })}
          />
          {t("lighting.enabled")}
        </label>
        <div className="v2-compact-field-grid">
          <label className="v2-prop-group">
            <span>{t("lighting.intensity")}</span>
            <input
              type="number" step={0.05} min={0} max={3}
              disabled={!dirEnabled}
              value={dirIntensity}
              onChange={(e) => onLighting({ dirIntensity: Number(e.target.value) })}
            />
          </label>
          <label className="v2-prop-group v2-color-row">
            <span>{t("lighting.color")}</span>
            <input
              type="color"
              disabled={!dirEnabled}
              value={dirColor}
              onChange={(e) => onLighting({ dirColor: e.target.value })}
            />
          </label>
        </div>
        <VectorField
          label={t("lighting.position")}
          value={dirPosition}
          step={0.5}
          disabled={!dirEnabled}
          onChange={(next) => onLighting({ dirPosition: next })}
        />
      </LightingSubsection>

      <LightingSubsection
        open={openBaseLight === "fill"}
        onOpenChange={(nextOpen) => handleBaseLightToggle("fill", nextOpen)}
        title={t("lighting.fillLight")}
        summary={fillEnabled ? Number(fillIntensity).toFixed(2) : t("lighting.sourceOff")}
      >
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            checked={fillEnabled}
            onChange={(e) => onLighting({ fillEnabled: e.target.checked })}
          />
          {t("lighting.enabled")}
        </label>
        <div className="v2-compact-field-grid">
          <label className="v2-prop-group">
            <span>{t("lighting.intensity")}</span>
            <input
              type="number" step={0.05} min={0} max={3}
              disabled={!fillEnabled}
              value={fillIntensity}
              onChange={(e) => onLighting({ fillIntensity: Number(e.target.value) })}
            />
          </label>
          <label className="v2-prop-group v2-color-row">
            <span>{t("lighting.color")}</span>
            <input
              type="color"
              disabled={!fillEnabled}
              value={fillColor}
              onChange={(e) => onLighting({ fillColor: e.target.value })}
            />
          </label>
        </div>
        <VectorField
          label={t("lighting.position")}
          value={fillPosition}
          step={0.5}
          disabled={!fillEnabled}
          onChange={(next) => onLighting({ fillPosition: next })}
        />
      </LightingSubsection>
      </LightingDisclosure>

      <LightingDisclosure
        open={openSection === "rendering"}
        onOpenChange={(nextOpen) => handleSectionToggle("rendering", nextOpen)}
        title={t("lighting.exposureAndShadows")}
        summary={t("lighting.renderingSummary", {
          exposure: Number(exposure).toFixed(2),
          shadows: shadowEnabled ? t("lighting.shadowsOn") : t("lighting.shadowsOff"),
        })}
      >
        <div className="v2-lp-section-header">
          <span>{t("lighting.renderingControls")}</span>
        </div>
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            checked={shadowEnabled}
            onChange={(e) => onLighting({ shadowEnabled: e.target.checked })}
          />
          {t("lighting.shadows")}
          <InfoHint text={t("lighting.shadowsHint")} />
        </label>
        <div className="v2-compact-field-grid">
          <label className="v2-prop-group">
            <span>
              {t("lighting.exposure")}
              <InfoHint text={t("lighting.exposureHint")} />
            </span>
            <input
              type="number" step={0.05} min={0.1} max={3}
              value={exposure}
              onChange={(e) => onLighting({ exposure: Number(e.target.value) })}
            />
          </label>
          <label className="v2-prop-group">
            <span>
              {t("lighting.studioEnvironmentIntensity")}
              <InfoHint text={t("lighting.studioEnvironmentIntensityHint")} />
            </span>
            <input
              type="number" step={0.05} min={0} max={3}
              value={studioEnvironmentIntensity}
              onChange={(e) => onLighting({ studioEnvironmentIntensity: Number(e.target.value) })}
            />
          </label>
        </div>
      </LightingDisclosure>
      </fieldset>

      <LightingDisclosure
        open={openSection === "ceiling"}
        onOpenChange={(nextOpen) => handleSectionToggle("ceiling", nextOpen)}
        title={t("lighting.ceilingLights")}
        summary={`${ceilingLights.length}/${MAX_CEILING_LIGHTS}`}
      >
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
        <div className="v2-lp-center-actions">
          <span>
            {t("lighting.addAtViewCenter")}
            <InfoHint text={t("lighting.ceilingLightsHint")} />
          </span>
          <button
            type="button"
            className="v2-toolbar-btn"
            disabled={ceilingLights.length >= MAX_CEILING_LIGHTS}
            onClick={() => onAddLight(CEILING_LIGHT_TYPES.PANEL)}
            aria-label={t("lighting.addPanelLight")}
          >
            <Plus size={12} /> {t("lighting.panel")}
          </button>
          <button
            type="button"
            className="v2-toolbar-btn"
            disabled={ceilingLights.length >= MAX_CEILING_LIGHTS}
            onClick={() => onAddLight(CEILING_LIGHT_TYPES.SPOT)}
            aria-label={t("lighting.addSpotlight")}
          >
            <Plus size={12} /> {t("lighting.spot")}
          </button>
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
        {ceilingLights.length > 0 && (
          <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" onClick={onAttachAllToCeiling}>
            {t("lighting.attachAllToCeiling")}
          </button>
        )}
        {placingOnSurface && (
          <p className="v2-lp-warn is-info">
            {t("lighting.clickCeilingSurfaceHint")}
          </p>
        )}
        <div className="v2-lp-scale-row">
          <span className="v2-lp-scale-label">
            {t("lighting.ceilingScale")}
            <InfoHint text={t("lighting.ceilingScaleHint")} />
          </span>
          <input
            type="range" min={0} max={3} step={0.05}
            value={ceilingScaleDraft}
            className="v2-lp-scale-slider"
            onChange={(e) => handleCeilingScaleChange(Number(e.target.value))}
          />
          <span className="v2-lp-scale-value">{ceilingScaleDraft.toFixed(2)}×</span>
        </div>
      </LightingDisclosure>

      <LightingDisclosure
        open={openSection === "distribution"}
        onOpenChange={(nextOpen) => handleSectionToggle("distribution", nextOpen)}
        title={t("lighting.autoDistribute")}
        summary={`${autoCount} · ${autoType === CEILING_LIGHT_TYPES.SPOT ? t("lighting.spot") : t("lighting.panel")}`}
      >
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
                onCancelAutoDistribute();
              }}
            />
          </label>
          <label className="v2-prop-group">
            <span>{t("lighting.type")}</span>
            <select value={autoType} onChange={(e) => {
              setAutoType(e.target.value);
              setConfirmDistribute(false);
              onCancelAutoDistribute();
            }}>
              <option value={CEILING_LIGHT_TYPES.PANEL}>{t("lighting.panel")}</option>
              <option value={CEILING_LIGHT_TYPES.SPOT}>{t("lighting.spot")}</option>
            </select>
          </label>
        </div>
        {confirmDistribute && (
          <p className="v2-lp-warn">
            {ceilingLights.length > 0
              ? t("lighting.confirmReplace", { count: ceilingLights.length })
              : t("lighting.distributionPreview")}
          </p>
        )}
        <button
          type="button"
          className={`v2-toolbar-btn v2-toolbar-btn--wide${confirmDistribute ? " v2-toolbar-btn--danger" : ""}`}
          disabled={!canAutoDistribute}
          onClick={handleDistribute}
        >
          <LayoutGrid size={13} /> {distributionPreviewActive
            ? t("lighting.applyDistribution")
            : t("lighting.distributeLights", { count: autoCount, type: autoType === CEILING_LIGHT_TYPES.SPOT ? t("lighting.spot").toLowerCase() : t("lighting.panel").toLowerCase() })}
        </button>
        {distributionPreviewActive && (
          <button type="button" className="v2-toolbar-btn v2-toolbar-btn--wide" onClick={cancelDistributionPreview}>
            {t("lighting.cancelDistribution")}
          </button>
        )}
        {!canAutoDistribute && <p className="v2-lp-warn">{t("lighting.invalidDistributionBounds")}</p>}
      </LightingDisclosure>

      <LightingDisclosure
        open={openSection === "presets"}
        onOpenChange={(nextOpen) => handleSectionToggle("presets", nextOpen)}
        title={t("lighting.presets")}
        summary={t("lighting.presetsSummary", { count: presets.length })}
      >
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
      </LightingDisclosure>
    </div>
  );
}

function LightingDisclosure({ children, flush = false, onOpenChange, open, summary, title }) {
  return (
    <details
      className="v2-lighting-disclosure"
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
    >
      <summary>
        <span className="v2-lighting-disclosure__title">{title}</span>
        <span className="v2-lighting-disclosure__meta">{summary}</span>
        <ChevronDown aria-hidden="true" size={14} />
      </summary>
      <div className={`v2-lighting-disclosure__body${flush ? " is-flush" : ""}`}>
        {children}
      </div>
    </details>
  );
}

function LightingSubsection({ children, onOpenChange, open, summary, title }) {
  return (
    <details
      className="v2-lp-subsection"
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
    >
      <summary>
        <span>{title}</span>
        <small>{summary}</small>
        <ChevronDown aria-hidden="true" size={13} />
      </summary>
      <div className="v2-lp-subsection__body">{children}</div>
    </details>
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
