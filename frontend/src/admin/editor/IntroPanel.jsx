import { useEffect } from "react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import {
  DIRECTION_OPTIONS,
  INTRO_EASINGS,
  INTRO_PRESETS,
  PRESET_IDS,
  createDefaultIntroConfig,
  resolveIntroConfig,
} from "../../canvas/introPresets";

const PRESET_ICONS = {
  dolly_in: "->",
  arc_reveal: "/>",
  rise: "^",
  zoom_burst: "<-",
};

export function IntroPanel() {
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
      <section className="pe-panel">
        <h3 className="pe-panel-title">Intro Animation</h3>
        <label className="pe-label pe-label--inline">
          <input type="checkbox" checked={enabled} onChange={handleToggle} />
          <span>Enable intro animation</span>
        </label>
        <label className="pe-label pe-label--inline">
          <input
            type="checkbox"
            checked={intro.autoPlay !== false}
            disabled={!enabled}
            onChange={(e) => patchIntro({ autoPlay: e.target.checked }, { preview: false })}
          />
          <span>Auto play in showroom</span>
        </label>
      </section>

      <section className={`pe-panel${!enabled ? " pe-intro-disabled" : ""}`}>
        <h3 className="pe-panel-title">Preset</h3>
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
                <span className="pe-intro-card__name">{preset.label}</span>
                <span className="pe-intro-card__desc">{preset.description}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className={`pe-panel${!enabled ? " pe-intro-disabled" : ""}`}>
        <div className="pe-panel-header">
          <h3 className="pe-panel-title">Timing</h3>
          <span className="pe-muted">{selectedPreset.label}</span>
        </div>
        <RangeField
          label="Duration"
          value={intro.durationMs}
          min={800}
          max={5000}
          step={100}
          suffix="ms"
          onChange={(durationMs) => patchIntro({ durationMs })}
        />
        <RangeField
          label="Delay"
          value={intro.delayMs}
          min={0}
          max={2000}
          step={100}
          suffix="ms"
          onChange={(delayMs) => patchIntro({ delayMs })}
        />
        <label className="pe-label">
          <span>Easing</span>
          <select value={intro.easingId} onChange={(e) => patchIntro({ easingId: e.target.value })}>
            {Object.entries(INTRO_EASINGS).map(([id, easing]) => (
              <option key={id} value={id}>{easing.label}</option>
            ))}
          </select>
        </label>
      </section>

      <section className={`pe-panel${!enabled ? " pe-intro-disabled" : ""}`}>
        <h3 className="pe-panel-title">Motion</h3>
        <RangeField
          label="Intensity"
          value={intro.intensity}
          min={0.25}
          max={2.5}
          step={0.05}
          onChange={(intensity) => patchIntro({ intensity })}
        />
        <RangeField
          label="Start Height"
          value={intro.startHeightOffset}
          min={-4}
          max={4}
          step={0.1}
          onChange={(startHeightOffset) => patchIntro({ startHeightOffset })}
        />
      </section>

      <section className={`pe-panel${!enabled ? " pe-intro-disabled" : ""}`}>
        <h3 className="pe-panel-title">Direction</h3>
        <div className="pe-segmented">
          {DIRECTION_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className={intro.directionId === option.id ? "is-active" : ""}
              onClick={() => patchIntro({ directionId: option.id, startAngleDeg: option.angleDeg })}
            >
              {option.label}
            </button>
          ))}
        </div>
        {intro.directionId === "custom" && (
          <RangeField
            label="Angle"
            value={intro.startAngleDeg}
            min={-180}
            max={180}
            step={5}
            suffix="deg"
            onChange={(startAngleDeg) => patchIntro({ startAngleDeg })}
          />
        )}
      </section>

      <div className="pe-panel">
        <button
          type="button"
          className="pe-btn pe-btn--secondary"
          style={{ width: "100%" }}
          onClick={replayIntro}
          disabled={!enabled}
        >
          Play Preview
        </button>
      </div>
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
