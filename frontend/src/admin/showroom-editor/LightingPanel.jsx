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
import {
  createWindowDaylightLightingConfig,
  isWindowDaylightLightingConfig,
  TRANSPARENT_SHADOW_MODES,
} from "../../showroom-v2/showroomLightingRuntime";
import {
  createSunDirectionPatch,
  SUN_DIRECTION_LIMITS,
  SUN_DIRECTION_PRESETS,
  sunAnglesFromDirectionalLight,
} from "../../showroom-v2/sunDirection";
import {
  LOCAL_LIGHT_TYPES,
  MAX_LOCAL_LIGHTS,
} from "../../showroom-v2/localLights";

const KELVIN_PRESETS = [
  { label: "2.7K", value: 2700 },
  { label: "3K", value: 3000 },
  { label: "4K", value: 4000 },
  { label: "5K", value: 5000 },
  { label: "6.5K", value: 6500 },
];

const SUN_DIRECTION_PRESET_OPTIONS = [
  { id: "MORNING", labelKey: "sunPresetMorning" },
  { id: "NOON", labelKey: "sunPresetNoon" },
  { id: "AFTERNOON", labelKey: "sunPresetAfternoon" },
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
  localLights = [],
  canAutoDistribute = true,
  environmentConfig = {},
  environments = [],
  isLegacyLighting,
  lightingConfig,
  qualityPreviewTier = "auto",
  resolvedQualityTier = "balanced",
  previewModernLighting,
  selectedLightId,
  onLighting,
  onQualityPreviewTierChange,
  onApplyModernLighting,
  onAttachAllToCeiling,
  onCancelModernLightingPreview,
  onPreviewModernLighting,
  onAddLight,
  onSelectLight,
  onSelectLocalLight,
  onUpdateLight,
  onRemoveLight,
  onDuplicateLight,
  onAddLocalLight,
  onUpdateLocalLight,
  onRemoveLocalLight,
  onDuplicateLocalLight,
  onEnvironment,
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

  const selectedEnvironment = environments.find((environment) => environment.id === environmentConfig.id) ?? null;

  const ambientEnabled = lightingConfig?.ambientEnabled !== false;
  const ambientIntensity = lightingConfig?.ambientIntensity ?? DEFAULT_AMBIENT_INTENSITY;
  const ambientSkyColor = lightingConfig?.ambientSkyColor ?? DEFAULT_AMBIENT_SKY_COLOR;
  const ambientGroundColor = lightingConfig?.ambientGroundColor ?? DEFAULT_AMBIENT_GROUND_COLOR;

  const dirEnabled = lightingConfig?.dirEnabled !== false;
  const dirIntensity = lightingConfig?.dirIntensity ?? DEFAULT_DIR_INTENSITY;
  const dirColor = lightingConfig?.dirColor ?? DEFAULT_KEY_LIGHT_COLOR;
  const dirPosition = lightingConfig?.dirPosition ?? DEFAULT_KEY_LIGHT_POSITION;
  const dirTarget = lightingConfig?.dirTarget ?? [0, 0, 0];
  const sunDirection = sunAnglesFromDirectionalLight(dirPosition, dirTarget);
  const sunAzimuth = Math.round(sunDirection.azimuthDegrees);
  const sunElevation = Math.round(sunDirection.elevationDegrees);
  const activeSunPresetId = SUN_DIRECTION_PRESET_OPTIONS.find(({ id }) => {
    const preset = SUN_DIRECTION_PRESETS[id];
    return preset.azimuthDegrees === sunAzimuth && preset.elevationDegrees === sunElevation;
  })?.id ?? null;
  const windowDaylightActive = isWindowDaylightLightingConfig(lightingConfig);
  const dirShadowIntensity = lightingConfig?.dirShadowIntensity ?? 1;
  const dirShadowBlurSamples = lightingConfig?.dirShadowBlurSamples ?? 8;
  const transparentShadowMode = lightingConfig?.transparentShadowMode ?? TRANSPARENT_SHADOW_MODES.LEGACY;
  const postProcessing = lightingConfig?.postProcessing ?? {};
  const ambientOcclusion = postProcessing.ambientOcclusion ?? {};
  const bloom = postProcessing.bloom ?? {};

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

  function updateSunDirection(next) {
    onLighting(
      createSunDirectionPatch(lightingConfig, {
        azimuthDegrees: next.azimuthDegrees ?? sunAzimuth,
        elevationDegrees: next.elevationDegrees ?? sunElevation,
      }),
      "update_sun_direction",
    );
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
        <EnvironmentControls
          environmentConfig={environmentConfig}
          environments={environments}
          onEnvironment={onEnvironment}
          selectedEnvironment={selectedEnvironment}
        />
        <section className="v2-lighting-quick">
          <div className="v2-lighting-quick__header">
            <strong>{t("lighting.essentials")}</strong>
            <span>{t("lighting.baseLightingSummary", {
              count: [ambientEnabled, dirEnabled, fillEnabled].filter(Boolean).length,
            })}</span>
          </div>
          <div className={`v2-lighting-preset${windowDaylightActive ? " is-active" : ""}`}>
            <span>
              <strong>{t("lighting.windowDaylightPreset")}</strong>
              <small role="status">{t(windowDaylightActive ? "lighting.windowDaylightActive" : "lighting.windowDaylightInactive")}</small>
            </span>
            <button
              type="button"
              className="v2-toolbar-btn"
              title={t(windowDaylightActive ? "lighting.reapplyWindowDaylight" : "lighting.applyWindowDaylight")}
              onClick={() => onLighting(
                createWindowDaylightLightingConfig(lightingConfig),
                "apply_window_daylight",
              )}
            >
              {t(windowDaylightActive ? "lighting.reapplyWindowDaylight" : "lighting.applyWindowDaylight")}
            </button>
          </div>
          <div className="v2-lighting-sun-presets" role="group" aria-label={t("lighting.timeOfDay")}>
            <span>{t("lighting.timeOfDay")}</span>
            <div>
              {SUN_DIRECTION_PRESET_OPTIONS.map(({ id, labelKey }) => (
                <button
                  key={id}
                  type="button"
                  className={activeSunPresetId === id ? "is-active" : ""}
                  disabled={!dirEnabled}
                  aria-pressed={activeSunPresetId === id}
                  onClick={() => updateSunDirection(SUN_DIRECTION_PRESETS[id])}
                >
                  {t(`lighting.${labelKey}`)}
                </button>
              ))}
            </div>
          </div>
          <LightingDisclosure
            compact
            title={t("lighting.sunDirection")}
            summary={`${sunAzimuth}\u00B0 / ${sunElevation}\u00B0`}
          >
            <section className="v2-lighting-sun-direction">
            <div className="v2-lighting-sun-direction__header">
              <strong>{t("lighting.sunDirection")}</strong>
              <span>{sunAzimuth}° / {sunElevation}°</span>
            </div>
            <p>{t("lighting.sunDirectionHint")}</p>
            <div className="v2-lighting-sun-direction__fields">
              <label className="v2-prop-group">
                <span>{t("lighting.sunAzimuth")}</span>
                <input
                  type="number" min={0} max={359} step={1}
                  disabled={!dirEnabled}
                  value={sunAzimuth}
                  onChange={(event) => updateSunDirection({ azimuthDegrees: event.target.value })}
                />
              </label>
              <label className="v2-prop-group">
                <span>{t("lighting.sunElevation")}</span>
                <input
                  type="number"
                  min={SUN_DIRECTION_LIMITS.minElevationDegrees}
                  max={SUN_DIRECTION_LIMITS.maxElevationDegrees}
                  step={1}
                  disabled={!dirEnabled}
                  value={sunElevation}
                  onChange={(event) => updateSunDirection({ elevationDegrees: event.target.value })}
                />
              </label>
            </div>
            </section>
          </LightingDisclosure>
          <QuickLightControl
            checked={ambientEnabled}
            disabled={!ambientEnabled}
            label={t("lighting.ambientShort")}
            value={ambientIntensity}
            onEnabledChange={(enabled) => onLighting({ ambientEnabled: enabled })}
            onValueChange={(value) => onLighting({ ambientIntensity: value })}
          />
          <QuickLightControl
            checked={dirEnabled}
            disabled={!dirEnabled}
            label={t("lighting.keyLight")}
            value={dirIntensity}
            onEnabledChange={(enabled) => onLighting({ dirEnabled: enabled })}
            onValueChange={(value) => onLighting({ dirIntensity: value })}
          />
          <QuickLightControl
            checked={fillEnabled}
            disabled={!fillEnabled}
            label={t("lighting.fillLight")}
            value={fillIntensity}
            onEnabledChange={(enabled) => onLighting({ fillEnabled: enabled })}
            onValueChange={(value) => onLighting({ fillIntensity: value })}
          />
          <LightingDisclosure
            compact
            title={t("lighting.fineTuneLighting")}
            summary={t("lighting.fineTuneLightingSummary")}
          >
          <div className="v2-lighting-render-row">
            <label className="v2-prop-group">
              <span>{t("lighting.exposure")}</span>
              <input
                type="number" step={0.05} min={0.1} max={3}
                value={exposure}
                onChange={(e) => onLighting({ exposure: Number(e.target.value) })}
              />
            </label>
            <label className="v2-prop-group">
              <span>
                {t("lighting.environmentShort")}
                <InfoHint text={t("lighting.studioEnvironmentIntensityHint")} />
              </span>
              <input
                type="number" step={0.05} min={0} max={3}
                value={studioEnvironmentIntensity}
                onChange={(e) => onLighting({ studioEnvironmentIntensity: Number(e.target.value) })}
              />
            </label>
            <label className="v2-toggle v2-toggle--compact">
              <input
                type="checkbox"
                checked={shadowEnabled}
                onChange={(e) => onLighting({ shadowEnabled: e.target.checked })}
              />
              {t("lighting.shadows")}
            </label>
          </div>
          </LightingDisclosure>
        </section>

        <LightingDisclosure
          compact
          title={t("lighting.postProcessing")}
          summary={postProcessing.enabled ? t("lighting.postProcessingOn") : t("lighting.postProcessingOff")}
        >
          <label className="v2-prop-group">
            <span>{t("lighting.previewQualityTier")}</span>
            <select
              value={qualityPreviewTier}
              onChange={(event) => onQualityPreviewTierChange?.(event.target.value)}
            >
              <option value="auto">
                {t("lighting.previewQualityAuto", {
                  tier: t(`lighting.qualityTier.${resolvedQualityTier}`),
                })}
              </option>
              <option value="high">{t("lighting.qualityTier.high")}</option>
              <option value="balanced">{t("lighting.qualityTier.balanced")}</option>
              <option value="constrained">{t("lighting.qualityTier.constrained")}</option>
            </select>
            <small>{t("lighting.previewQualityTierHint")}</small>
          </label>
          <label className="v2-toggle">
            <input
              type="checkbox"
              checked={postProcessing.enabled === true}
              onChange={(event) => onLighting({
                postProcessing: { ...postProcessing, enabled: event.target.checked },
              })}
            />
            {t("lighting.enablePostProcessing")}
          </label>
          <label className="v2-toggle">
            <input
              type="checkbox"
              disabled={postProcessing.enabled !== true}
              checked={ambientOcclusion.enabled === true}
              onChange={(event) => onLighting({
                postProcessing: {
                  ...postProcessing,
                  ambientOcclusion: {
                    ...ambientOcclusion,
                    enabled: event.target.checked,
                  },
                },
              })}
            />
            {t("lighting.ambientOcclusion")}
          </label>
          <label className="v2-prop-group">
            <span>{t("lighting.ambientOcclusionIntensity")}</span>
            <input
              type="number"
              min={0}
              max={2}
              step={0.05}
              disabled={postProcessing.enabled !== true || ambientOcclusion.enabled !== true}
              value={ambientOcclusion.intensity ?? 1}
              onChange={(event) => onLighting({
                postProcessing: {
                  ...postProcessing,
                  ambientOcclusion: {
                    ...ambientOcclusion,
                    intensity: Number(event.target.value),
                  },
                },
              })}
            />
          </label>
          <label className="v2-toggle">
            <input
              type="checkbox"
              disabled={postProcessing.enabled !== true}
              checked={bloom.enabled === true}
              onChange={(event) => onLighting({
                postProcessing: {
                  ...postProcessing,
                  bloom: { ...bloom, enabled: event.target.checked },
                },
              })}
            />
            {t("lighting.bloom")}
          </label>
          <div className="v2-compact-field-grid">
            <label className="v2-prop-group">
              <span>{t("lighting.bloomStrength")}</span>
              <input
                type="number"
                min={0}
                max={2}
                step={0.05}
                disabled={postProcessing.enabled !== true || bloom.enabled !== true}
                value={bloom.strength ?? 0.3}
                onChange={(event) => onLighting({
                  postProcessing: {
                    ...postProcessing,
                    bloom: { ...bloom, strength: Number(event.target.value) },
                  },
                })}
              />
            </label>
            <label className="v2-prop-group">
              <span>{t("lighting.bloomThreshold")}</span>
              <input
                type="number"
                min={0}
                max={2}
                step={0.05}
                disabled={postProcessing.enabled !== true || bloom.enabled !== true}
                value={bloom.threshold ?? 1}
                onChange={(event) => onLighting({
                  postProcessing: {
                    ...postProcessing,
                    bloom: { ...bloom, threshold: Number(event.target.value) },
                  },
                })}
              />
            </label>
          </div>
          <p className="v2-panel-msg">{t("lighting.postProcessingQualityHint")}</p>
        </LightingDisclosure>

        <LightingDisclosure
          compact
          title={t("lighting.advancedLighting")}
          summary={t("lighting.colorsAndPositions")}
        >
          <section className="v2-lighting-advanced-group is-colors">
            <strong>{t("lighting.advancedAmbientLabel")}</strong>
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
          </section>
          <section className="v2-lighting-advanced-group is-vector">
            <strong>{t("lighting.advancedKeyLabel")}</strong>
            <label className="v2-prop-group v2-color-row v2-lighting-advanced-color">
              <span className="sr-only">{t("lighting.color")}</span>
              <input
                type="color"
                disabled={!dirEnabled}
                value={dirColor}
                onChange={(e) => onLighting({ dirColor: e.target.value })}
              />
            </label>
            <VectorField
              label={t("lighting.position")}
              value={dirPosition}
              step={0.5}
              disabled={!dirEnabled}
              onChange={(next) => onLighting({ dirPosition: next })}
            />
            <VectorField
              label={t("lighting.target")}
              value={dirTarget}
              step={0.5}
              disabled={!dirEnabled}
              onChange={(next) => onLighting({ dirTarget: next })}
            />
            <label className="v2-prop-group">
              <span>{t("lighting.shadowIntensity")}</span>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                disabled={!dirEnabled || !shadowEnabled}
                value={dirShadowIntensity}
                onChange={(event) => onLighting({
                  dirShadowIntensity: Number(event.target.value),
                })}
              />
            </label>
            <label className="v2-prop-group">
              <span>{t("lighting.shadowSoftness")}</span>
              <input
                type="number"
                min={1}
                max={16}
                step={1}
                disabled={!dirEnabled || !shadowEnabled}
                value={dirShadowBlurSamples}
                onChange={(event) => onLighting({
                  dirShadowBlurSamples: Math.round(Number(event.target.value)),
                })}
              />
            </label>
            <label className="v2-prop-group">
              <span>{t("lighting.transparentShadowMode")}</span>
              <select
                value={transparentShadowMode}
                disabled={!dirEnabled || !shadowEnabled}
                onChange={(event) => onLighting({
                  transparentShadowMode: event.target.value,
                })}
              >
                <option value={TRANSPARENT_SHADOW_MODES.LEGACY}>
                  {t("lighting.transparentShadowLegacy")}
                </option>
                <option value={TRANSPARENT_SHADOW_MODES.PASS_THROUGH}>
                  {t("lighting.transparentShadowPassThrough")}
                </option>
              </select>
            </label>
          </section>
          <section className="v2-lighting-advanced-group is-vector">
            <strong>{t("lighting.advancedFillLabel")}</strong>
            <label className="v2-prop-group v2-color-row v2-lighting-advanced-color">
              <span className="sr-only">{t("lighting.color")}</span>
              <input
                type="color"
                disabled={!fillEnabled}
                value={fillColor}
                onChange={(e) => onLighting({ fillColor: e.target.value })}
              />
            </label>
            <VectorField
              label={t("lighting.position")}
              value={fillPosition}
              step={0.5}
              disabled={!fillEnabled}
              onChange={(next) => onLighting({ fillPosition: next })}
            />
          </section>
        </LightingDisclosure>
      </fieldset>

      <section className="v2-lighting-ceiling-workflow">
        <div className="v2-lighting-ceiling-workflow__header">
          <strong>{t("lighting.ceilingLights")}</strong>
          <span>{ceilingLights.length}/{MAX_CEILING_LIGHTS}</span>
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
        <LightingDisclosure
          compact
          title={t("lighting.manageLights")}
          summary={t("lighting.manageLightsSummary", { ceiling: ceilingLights.length, local: localLights.length })}
        >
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
        <div className="v2-lp-section-header">
          <span>
            {t("lighting.localLights")}
            <InfoHint text={t("lighting.localLightsHint")} />
          </span>
          <span>{localLights.length}/{MAX_LOCAL_LIGHTS}</span>
        </div>
        <button
          type="button"
          className="v2-toolbar-btn v2-toolbar-btn--wide"
          disabled={localLights.length >= MAX_LOCAL_LIGHTS}
          onClick={onAddLocalLight}
        >
          <Plus size={12} /> {t("lighting.addPointLight")}
        </button>
        <div className="v2-lp-light-list">
          {localLights.map((light) => (
            <LightRow
              key={light.id}
              light={light}
              selected={light.id === selectedLightId}
              canDuplicate={localLights.length < MAX_LOCAL_LIGHTS}
              onSelect={() => onSelectLocalLight(light.id)}
              onToggleEnabled={() => onUpdateLocalLight(light.id, { enabled: !light.enabled })}
              onDuplicate={() => onDuplicateLocalLight(light.id)}
              onRemove={() => onRemoveLocalLight(light.id)}
            />
          ))}
        </div>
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
            aria-label={t("lighting.ceilingScale")}
            onChange={(e) => handleCeilingScaleChange(Number(e.target.value))}
          />
          <span className="v2-lp-scale-value">{ceilingScaleDraft.toFixed(2)}×</span>
        </div>
        </LightingDisclosure>
      </section>

      <LightingDisclosure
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

function LightingDisclosure({ children, compact = false, summary, title }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className={`v2-lighting-disclosure${compact ? " is-compact" : ""}`}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className="v2-lighting-disclosure__title">{title}</span>
        <span className="v2-lighting-disclosure__meta">{summary}</span>
        <ChevronDown aria-hidden="true" size={14} />
      </summary>
      <div className="v2-lighting-disclosure__body">
        {children}
      </div>
    </details>
  );
}

function EnvironmentControls({ environmentConfig, environments, onEnvironment, selectedEnvironment }) {
  const { t } = useTranslation("showroomEditor");
  const previewUrl = selectedEnvironment?.hdrAsset?.previewImage?.publicUrl ?? null;

  if (!onEnvironment) return null;

  return (
    <section className="v2-lighting-environment">
      <div className="v2-lighting-quick__header">
        <strong>{t("showroomInspector.environment")}</strong>
        <span>{selectedEnvironment?.name ?? t("inspector.noHdr")}</span>
      </div>
      <label className="v2-prop-group">
        <span>
          {t("showroomInspector.hdrPreset")}
          <InfoHint text={t("showroomInspector.hdrPresetHint")} />
        </span>
        <select
          name="environment-id"
          value={selectedEnvironment?.id ?? ""}
          onChange={(event) => {
            const nextEnvironment = environments.find((environment) => environment.id === event.target.value) ?? null;
            const isChangingEnvironment = nextEnvironment?.id !== selectedEnvironment?.id;
            onEnvironment({
              id: nextEnvironment?.id ?? null,
              name: nextEnvironment?.name ?? null,
              showBackground: nextEnvironment ? (isChangingEnvironment ? true : environmentConfig.showBackground !== false) : false,
              intensity: environmentConfig.intensity ?? 1,
              backgroundBlurriness: environmentConfig.backgroundBlurriness ?? 0.35,
            });
          }}
        >
          <option value="">{t("inspector.noHdr")}</option>
          {environmentConfig.id && !selectedEnvironment && (
            <option value="" disabled>{t("inspector.environmentMissing", { name: environmentConfig.name ?? environmentConfig.id })}</option>
          )}
          {environments.map((environment) => (
            <option key={environment.id} value={environment.id}>{environment.name}</option>
          ))}
        </select>
      </label>
      {selectedEnvironment && (
        <div className="v2-environment-preview" role="status">
          {previewUrl ? <img src={previewUrl} alt={t("showroomInspector.environmentPreviewAlt", { name: selectedEnvironment.name })} /> : <div className="v2-environment-preview__fallback" aria-hidden="true">HDR</div>}
          <span><small>{previewUrl ? t("showroomInspector.environmentPreviewReady") : t("showroomInspector.environmentPreviewUnavailable")}</small></span>
        </div>
      )}
      <label className="v2-toggle v2-toggle--compact">
        <input
          type="checkbox"
          name="show-environment-background"
          checked={Boolean(selectedEnvironment) && environmentConfig.showBackground !== false}
          disabled={!selectedEnvironment}
          onChange={(event) => onEnvironment({ showBackground: event.target.checked })}
        />
        {t("showroomInspector.showHdrImage")}
        <InfoHint text={t("showroomInspector.showHdrImageHint")} />
      </label>
      <LightingDisclosure
        compact
        title={t("showroomInspector.environmentFineTune")}
        summary={t("showroomInspector.intensitySummary", { value: (environmentConfig.intensity ?? 1).toFixed(2) })}
      >
        <div className="v2-compact-field-grid">
          <label className="v2-prop-group">
            <span>{t("showroomInspector.intensity")}</span>
            <input
              type="number"
              min={0}
              max={3}
              step={0.05}
              disabled={!selectedEnvironment}
              value={environmentConfig.intensity ?? 1}
              onChange={(event) => onEnvironment({ intensity: Number(event.target.value) })}
            />
          </label>
          <label className="v2-prop-group">
            <span>{t("showroomInspector.blur")}</span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              disabled={!selectedEnvironment}
              value={environmentConfig.backgroundBlurriness ?? 0.35}
              onChange={(event) => onEnvironment({ backgroundBlurriness: Number(event.target.value) })}
            />
          </label>
        </div>
      </LightingDisclosure>
    </section>
  );
}

function QuickLightControl({
  checked,
  disabled,
  label,
  onEnabledChange,
  onValueChange,
  value,
}) {
  return (
    <div className="v2-lighting-quick-row">
      <label className="v2-lighting-quick-row__toggle">
        <input
          type="checkbox"
          checked={checked}
          onChange={(event) => onEnabledChange(event.target.checked)}
        />
        <span>{label}</span>
      </label>
      <label className="v2-lighting-quick-row__value">
        <span className="sr-only">{label}</span>
        <input
          type="number"
          step={0.05}
          min={0}
          max={3}
          disabled={disabled}
          value={value}
          onChange={(event) => onValueChange(Number(event.target.value))}
        />
      </label>
    </div>
  );
}

function LightRow({ canDuplicate, light, selected, onSelect, onToggleEnabled, onDuplicate, onRemove }) {
  const { t } = useTranslation("showroomEditor");
  const typeLabel = light.type === LOCAL_LIGHT_TYPES.POINT
    ? t("lighting.point")
    : light.type === CEILING_LIGHT_TYPES.SPOT
      ? t("lighting.spot")
      : t("lighting.panel");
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
        <small>{typeLabel} · {light.intensity.toFixed(1)}</small>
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
  const normalizedColor = color?.toLowerCase();
  const selectedPreset = KELVIN_PRESETS.find(({ value }) => (
    kelvinToHex(value).toLowerCase() === normalizedColor
  ));

  return (
    <div className="v2-kelvin-row">
      <div className="v2-kelvin-heading">
        <span className="v2-kelvin-label">{t("lighting.colorTemperaturePresets")}</span>
        {!selectedPreset && (
          <span className="v2-kelvin-custom">{t("lighting.customColor")}</span>
        )}
      </div>
      <div className="v2-kelvin-presets" role="group" aria-label={t("lighting.colorTemperaturePresets")}>
        {KELVIN_PRESETS.map(({ label, value }) => {
          const hex = kelvinToHex(value);
          const isSelected = hex.toLowerCase() === normalizedColor;
          return (
            <button
              key={value}
              type="button"
              className={`v2-kelvin-chip${isSelected ? " is-selected" : ""}`}
              aria-pressed={isSelected}
              title={t("lighting.colorTemperaturePresetTitle", { value })}
              onClick={() => onUpdate({ color: hex })}
            >
              <span className="v2-kelvin-chip-swatch" style={{ backgroundColor: hex }} aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>
      <p className="v2-kelvin-hint">{t("lighting.colorTemperatureHint")}</p>
    </div>
  );
}
