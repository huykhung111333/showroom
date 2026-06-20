import { useEffect } from "react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { INTRO_PRESETS, PRESET_IDS } from "../../canvas/introPresets";

const PRESET_ICONS = {
  dolly_in:   "→",
  arc_reveal: "↗",
  rise:       "↑",
  zoom_burst: "←",
};

export function IntroPanel() {
  const draftConfig  = useProductEditorStore((s) => s.draftConfig);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const replayIntro  = useProductEditorStore((s) => s.replayIntro);

  const intro   = draftConfig.introConfig ?? { enabled: false, presetId: "dolly_in" };
  const enabled = intro.enabled === true;

  // Auto-preview when tab is opened (if intro is already enabled)
  useEffect(() => {
    if (enabled) replayIntro();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function handleToggle(e) {
    const next = e.target.checked;
    updateConfig({ introConfig: { ...intro, enabled: next } });
    if (next) replayIntro();
  }

  function handlePresetSelect(presetId) {
    updateConfig({ introConfig: { ...intro, presetId } });
    replayIntro();
  }

  return (
    <div className="pe-intro-panel">
      <section className="pe-panel">
        <h3 className="pe-panel-title">Intro Animation</h3>
        <label className="pe-label pe-label--inline">
          <input type="checkbox" checked={enabled} onChange={handleToggle} />
          <span>Enable intro animation</span>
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

      <div className="pe-panel">
        <button
          type="button"
          className="pe-btn pe-btn--secondary"
          style={{ width: "100%" }}
          onClick={replayIntro}
          disabled={!enabled}
        >
          ▶ Play Preview
        </button>
      </div>
    </div>
  );
}
