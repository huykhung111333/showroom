import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Play } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import {
  DIRECTION_OPTIONS,
  INTRO_EASINGS,
  INTRO_PRESETS,
  PRESET_IDS,
  createDefaultIntroConfig,
  resolveIntroConfig,
} from "../../canvas/introPresets";
import { EditorIconButton } from "./EditorIconButton";
import { EditorSection, EditorSectionHeader } from "./EditorPanelPrimitives";

const PRESET_ICONS = {
  dolly_in: "->",
  arc_reveal: "/>",
  rise: "^",
  zoom_burst: "<-",
};

export function IntroPanel() {
  const { t } = useTranslation("editor");
  const draftConfig  = useProductEditorStore((s) => s.draftConfig);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const replayIntro  = useProductEditorStore((s) => s.replayIntro);

  const intro = normalizeIntro(draftConfig.introConfig);
  const enabled = intro.enabled === true;
  const selectedPreset = INTRO_PRESETS[intro.presetId];

  useEffect(() => {
    if (enabled) replayIntro();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function patchIntro(patch, { preview = true } = {}) {
    const next = normalizeIntro({ ...intro, ...patch });
    updateConfig({ introConfig: next });
    if (preview && next.enabled) window.requestAnimationFrame(() => replayIntro());
  }

  function handleToggle(e) {
    patchIntro({ enabled: e.target.checked }, { preview: e.target.checked });
  }

  function handlePresetSelect(presetId) {
    const current = normalizeIntro({ ...intro, presetId });
    patchIntro({
      ...createDefaultIntroConfig(presetId),
      enabled: current.enabled,
      autoPlay: current.autoPlay,
      delayMs: current.delayMs,
    });
  }

  return (
    <div className="pe-intro-panel">
      <EditorSection>
        <EditorSectionHeader
          meta={enabled ? t("introPanel.enabled") : t("introPanel.disabled")}
          actions={
            <EditorIconButton
              aria-label={t("introPanel.playPreview")}
              className="pe-intro-play-preview"
              tooltip={t("introPanel.playPreview")}
              onClick={replayIntro}
              disabled={!enabled}
            >
              <Play size={14} strokeWidth={2} />
            </EditorIconButton>
          }
        >
          {t("introPanel.introAnimation")}
        </EditorSectionHeader>
        <label className="pe-label pe-label--inline">
          <input type="checkbox" checked={enabled} onChange={handleToggle} />
          <span>{t("introPanel.enableIntro")}</span>
        </label>
        <label className="pe-label pe-label--inline">
          <input
            type="checkbox"
            checked={intro.autoPlay !== false}
            disabled={!enabled}
            onChange={(e) => patchIntro({ autoPlay: e.target.checked }, { preview: false })}
          />
          <span>{t("introPanel.autoPlay")}</span>
        </label>
      </EditorSection>

      {enabled && (
      <>
      <EditorSection>
        <EditorSectionHeader>{t("introPanel.preset")}</EditorSectionHeader>
        <div className="pe-intro-grid">
          {PRESET_IDS.map((id) => {
            const preset = INTRO_PRESETS[id];
            return (
              <button
                key={id}
                type="button"
                className={`pe-intro-card${intro.presetId === id ? " pe-intro-card--active" : ""}`}
                onClick={() => handlePresetSelect(id)}
                disabled={!enabled}
              >
                <span className="pe-intro-card__icon">{PRESET_ICONS[id]}</span>
                <span className="pe-intro-card__name">{t(preset.labelKey)}</span>
                <span className="pe-intro-card__desc">{t(preset.descriptionKey)}</span>
              </button>
            );
          })}
        </div>
      </EditorSection>

      <details className="pe-editor-advanced">
        <summary>{t("introPanel.advancedControls", { preset: t(selectedPreset.labelKey) })}</summary>
      <EditorSection>
        <EditorSectionHeader>{t("introPanel.controls")}</EditorSectionHeader>
        <div className="pe-intro-control-grid">
        <RangeField
          label={t("introPanel.duration")}
          value={intro.durationMs}
          min={800}
          max={5000}
          step={100}
          suffix="ms"
          onChange={(durationMs) => patchIntro({ durationMs })}
        />
        <RangeField
          label={t("introPanel.delay")}
          value={intro.delayMs}
          min={0}
          max={2000}
          step={100}
          suffix="ms"
          onChange={(delayMs) => patchIntro({ delayMs })}
        />
        <label className="pe-label">
          <span>{t("introPanel.easing")}</span>
          <select value={intro.easingId} onChange={(e) => patchIntro({ easingId: e.target.value })}>
            {Object.entries(INTRO_EASINGS).map(([id, easing]) => (
              <option key={id} value={id}>{t(easing.labelKey)}</option>
            ))}
          </select>
        </label>
        <RangeField
          label={t("introPanel.intensity")}
          value={intro.intensity}
          min={0.25}
          max={2.5}
          step={0.05}
          onChange={(intensity) => patchIntro({ intensity })}
        />
        <RangeField
          label={t("introPanel.startHeight")}
          value={intro.startHeightOffset}
          min={-4}
          max={4}
          step={0.1}
          onChange={(startHeightOffset) => patchIntro({ startHeightOffset })}
        />
        </div>
        <div className="pe-segmented">
          {DIRECTION_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={intro.directionId === option.id ? "is-active" : ""}
              onClick={() => patchIntro({ directionId: option.id, startAngleDeg: option.angleDeg })}
            >
              {t(option.labelKey)}
            </button>
          ))}
        </div>
        {intro.directionId === "custom" && (
          <RangeField
            label={t("introPanel.angle")}
            value={intro.startAngleDeg}
            min={-180}
            max={180}
            step={5}
            suffix="deg"
            onChange={(startAngleDeg) => patchIntro({ startAngleDeg })}
          />
        )}
      </EditorSection>
      </details>
      </>
      )}
    </div>
  );
}

function RangeField({ label, max, min, onChange, step, suffix = "", value }) {
  return (
    <label className="pe-range-field">
      <span>
        {label}
        <strong>{formatValue(value, suffix)}</strong>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

function normalizeIntro(config) {
  const fallback = createDefaultIntroConfig(config?.presetId ?? "dolly_in");
  const resolved = resolveIntroConfig({ ...fallback, ...config });
  return {
    ...fallback,
    ...config,
    enabled: config?.enabled === true,
    presetId: resolved.presetId,
    durationMs: resolved.durationMs,
    intensity: resolved.intensity,
    easingId: resolved.easingId,
    directionId: resolved.directionId,
    startAngleDeg: resolved.startAngleDeg,
    startHeightOffset: resolved.startHeightOffset,
    delayMs: resolved.delayMs,
    autoPlay: resolved.autoPlay,
  };
}

function formatValue(value, suffix) {
  const normalized = Number.isInteger(value) ? value : Number(value).toFixed(2);
  return suffix ? `${normalized}${suffix}` : normalized;
}
