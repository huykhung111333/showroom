import { useState } from "react";
import { Camera, Library, RotateCcw } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { DEFAULT_HDR_BACKGROUND_BLUR } from "../../viewer/environmentDisplay";
import { PresetPickerModal } from "./PresetPickerModal";
import { EditorIconButton } from "./EditorIconButton";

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
  { value: "orbit", label: "Orbit" },
  { value: "showcase", label: "Showcase" },
];

const DEFAULT_MIN_ZOOM = 0.5;
const DEFAULT_MAX_ZOOM = 50;
const MIN_ZOOM_LIMIT = 0.1;
const MAX_ZOOM_LIMIT = 100;
const ZOOM_GAP = 0.1;

export function SettingsPanel({ adminApiKey }) {
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const currentCameraState = useProductEditorStore((s) => s.currentCameraState);
  const [presetModal, setPresetModal] = useState(null);

  function updateSection(section, patch) {
    updateConfig({ [section]: { ...(draftConfig[section] ?? {}), ...patch } });
  }

  function setCameraViewFromCurrent() {
    if (!currentCameraState?.position) return;
    updateSection("cameraConfig", { position: currentCameraState.position, target: currentCameraState.target });
  }

  function resetCameraViewToAutoFit() {
    updateSection("cameraConfig", { position: null, target: null });
  }

  const env = draftConfig.environmentConfig ?? {};
  const floor = draftConfig.floorConfig ?? {};
  const lighting = draftConfig.lightingConfig ?? {};
  const camera = draftConfig.cameraConfig ?? {};
  const hdrBackgroundVisible = Boolean(env.id) && env.showBackground !== false;
  const hdrBlur = clamp(Number(env.backgroundBlurriness ?? DEFAULT_HDR_BACKGROUND_BLUR), 0, 1);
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
    <div className="pe-view-panel">
      {presetModal && (
        <PresetPickerModal
          category={presetModal}
          adminApiKey={adminApiKey}
          onClose={() => setPresetModal(null)}
        />
      )}

      <ViewGroup title="Environment">
        <ControlRow label="HDR">
          <select
            className="pe-view-select"
            value={env.id ?? ""}
            onChange={(e) => updateSection("environmentConfig", { id: e.target.value || null })}
          >
            {ENVIRONMENT_PRESETS.map((preset) => (
              <option key={preset.value} value={preset.value}>{preset.label}</option>
            ))}
          </select>
        </ControlRow>
        <ToggleRow
          checked={env.showBackground !== false}
          label="Background"
          onChange={(checked) => updateSection("environmentConfig", { showBackground: checked })}
        />
        <SliderRow
          disabled={!hdrBackgroundVisible}
          label="Blur"
          max="1"
          min="0"
          step="0.05"
          value={hdrBlur}
          valueLabel={`${Math.round(hdrBlur * 100)}%`}
          onChange={(value) => updateSection("environmentConfig", { backgroundBlurriness: clamp(value, 0, 1) })}
        />
      </ViewGroup>

      <ViewGroup title="Public view mode">
        <div className="pe-view-segment" role="radiogroup" aria-label="Public view mode">
          {VIEW_MODES.map((mode) => {
            const active = (draftConfig.viewMode ?? "orbit") === mode.value;
            return (
              <button
                key={mode.value}
                type="button"
                className={active ? "is-active" : ""}
                aria-pressed={active}
                onClick={() => updateConfig({ viewMode: mode.value })}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </ViewGroup>

      <ViewGroup
        title="Floor"
        action={
          <EditorIconButton aria-label="Browse floor presets" tooltip="Browse floor presets" onClick={() => setPresetModal("floor")}>
            <Library size={14} strokeWidth={1.9} />
          </EditorIconButton>
        }
      >
        <ToggleRow
          checked={floor.visible !== false}
          label="Floor"
          onChange={(checked) => updateSection("floorConfig", { visible: checked })}
        />
        {floor.visible !== false && (
          <ControlRow label="Color">
            <div className="pe-view-color-control">
              <input
                aria-label="Floor color"
                type="color"
                value={floor.color ?? "#0f1117"}
                onChange={(e) => updateSection("floorConfig", { color: e.target.value })}
              />
              <code>{floor.color ?? "#0f1117"}</code>
            </div>
          </ControlRow>
        )}
      </ViewGroup>

      <ViewGroup
        title="Lighting"
        action={
          <EditorIconButton aria-label="Browse lighting presets" tooltip="Browse lighting presets" onClick={() => setPresetModal("lighting")}>
            <Library size={14} strokeWidth={1.9} />
          </EditorIconButton>
        }
      >
        <SliderRow
          label="Ambient"
          max="2"
          min="0"
          step="0.05"
          value={lighting.ambientIntensity ?? 0.6}
          valueLabel={`${((lighting.ambientIntensity ?? 0.6) * 100).toFixed(0)}%`}
          onChange={(value) => updateSection("lightingConfig", { ambientIntensity: value })}
        />
        <SliderRow
          label="Key light"
          max="3"
          min="0"
          step="0.05"
          value={lighting.dirIntensity ?? 1.0}
          valueLabel={`${((lighting.dirIntensity ?? 1.0) * 100).toFixed(0)}%`}
          onChange={(value) => updateSection("lightingConfig", { dirIntensity: value })}
        />
        <ToggleRow
          checked={lighting.shadowEnabled !== false}
          label="Shadows"
          onChange={(checked) => updateSection("lightingConfig", { shadowEnabled: checked })}
        />
      </ViewGroup>

      <ViewGroup
        title="Camera"
        action={
          <>
            <EditorIconButton
              aria-label="Set current view as default"
              tooltip="Set current view as default"
              onClick={setCameraViewFromCurrent}
              disabled={!currentCameraState?.position}
            >
              <Camera size={14} strokeWidth={2} />
            </EditorIconButton>
            <EditorIconButton
              aria-label="Reset to auto-fit"
              tooltip="Reset to auto-fit"
              onClick={resetCameraViewToAutoFit}
              disabled={!camera.position}
            >
              <RotateCcw size={14} strokeWidth={2} />
            </EditorIconButton>
          </>
        }
      >
        <SliderRow
          label="FOV"
          max="90"
          min="20"
          step="1"
          value={camera.fov ?? 45}
          valueLabel={`${camera.fov ?? 45}deg`}
          onChange={(value) => updateSection("cameraConfig", { fov: parseInt(value, 10) })}
        />
        <SliderRow
          label="Min zoom"
          max={Math.max(MIN_ZOOM_LIMIT, maxZoom - ZOOM_GAP)}
          min={MIN_ZOOM_LIMIT}
          step="0.1"
          value={minZoom}
          valueLabel={minZoom.toFixed(1)}
          onChange={(value) => updateZoomLimit("minDistance", value)}
        />
        <SliderRow
          label="Max zoom"
          max={MAX_ZOOM_LIMIT}
          min={Math.min(MAX_ZOOM_LIMIT, minZoom + ZOOM_GAP)}
          step="0.5"
          value={maxZoom}
          valueLabel={maxZoom.toFixed(1)}
          onChange={(value) => updateZoomLimit("maxDistance", value)}
        />
      </ViewGroup>
    </div>
  );
}

function ViewGroup({ action = null, children, title }) {
  return (
    <section className="pe-view-group">
      <div className="pe-view-group__header">
        <h3 className="pe-panel-title">{title}</h3>
        {action ? <div className="pe-view-group__action">{action}</div> : null}
      </div>
      <div className="pe-view-group__body">{children}</div>
    </section>
  );
}

function ControlRow({ children, label }) {
  return (
    <label className="pe-view-row">
      <span className="pe-view-row__label">{label}</span>
      <span className="pe-view-row__control">{children}</span>
    </label>
  );
}

function SliderRow({ disabled = false, label, max, min, onChange, step, value, valueLabel }) {
  return (
    <label className={`pe-view-row pe-view-row--slider${disabled ? " is-disabled" : ""}`}>
      <span className="pe-view-row__label">{label}</span>
      <input
        type="range"
        disabled={disabled}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <strong>{valueLabel}</strong>
    </label>
  );
}

function ToggleRow({ checked, disabled = false, label, onChange }) {
  return (
    <label className={`pe-view-toggle${disabled ? " is-disabled" : ""}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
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
