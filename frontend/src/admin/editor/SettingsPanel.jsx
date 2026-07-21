import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, Library, RotateCcw } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { DEFAULT_HDR_BACKGROUND_BLUR } from "../../viewer/environmentDisplay";
import { PresetPickerModal } from "./PresetPickerModal";
import { EditorIconButton } from "./EditorIconButton";
import { loadAdminEnvironments } from "../adminApi";

const VIEW_MODES = [
  { value: "orbit", labelKey: "settingsPanel.viewModes.orbit" },
  { value: "showcase", labelKey: "settingsPanel.viewModes.showcase" },
];

const DEFAULT_MIN_ZOOM = 0.5;
const DEFAULT_MAX_ZOOM = 50;
const MIN_ZOOM_LIMIT = 0.1;
const MAX_ZOOM_LIMIT = 100;
const ZOOM_GAP = 0.1;

export function SettingsPanel({ adminApiKey }) {
  const { t } = useTranslation("editor");
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const currentCameraState = useProductEditorStore((s) => s.currentCameraState);
  const [presetModal, setPresetModal] = useState(null);
  const [environmentCatalog, setEnvironmentCatalog] = useState({ loading: true, items: [], error: false });

  useEffect(() => {
    const controller = new AbortController();
    loadAdminEnvironments(adminApiKey, { status: "PUBLIC", signal: controller.signal })
      .then((items) => setEnvironmentCatalog({ loading: false, items: Array.isArray(items) ? items : items.data ?? [], error: false }))
      .catch((error) => {
        if (error.name !== "AbortError") setEnvironmentCatalog({ loading: false, items: [], error: true });
      });
    return () => controller.abort();
  }, [adminApiKey]);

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
  const environmentId = env.environmentId ?? env.id ?? "";
  const readyEnvironments = useMemo(
    () => environmentCatalog.items.filter((item) => item.status === "PUBLIC" && item.hdrReady === true && item.hdrPublicUrl),
    [environmentCatalog.items],
  );
  const selectedEnvironmentAvailable = !environmentId || readyEnvironments.some((item) => item.id === environmentId);
  const floor = draftConfig.floorConfig ?? {};
  const lighting = draftConfig.lightingConfig ?? {};
  const camera = draftConfig.cameraConfig ?? {};
  const hdrBackgroundVisible = Boolean(environmentId) && selectedEnvironmentAvailable && env.showBackground !== false;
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

  function updateEnvironment(patch) {
    const nextId = patch.environmentId !== undefined ? patch.environmentId : environmentId;
    if (!nextId) {
      updateConfig({ environmentConfig: null });
      return;
    }
    const selected = readyEnvironments.find((item) => item.id === nextId);
    updateConfig({
      environmentConfig: {
        environmentId: nextId,
        id: nextId,
        name: selected?.name ?? env.name ?? null,
        hdrAssetId: selected?.hdrAssetId ?? env.hdrAssetId ?? null,
        hdrPublicUrl: selected?.hdrPublicUrl ?? env.hdrPublicUrl ?? null,
        hdrReady: selected?.hdrReady ?? env.hdrReady ?? false,
        showBackground: patch.showBackground ?? env.showBackground ?? false,
        intensity: patch.intensity ?? env.intensity ?? 1,
        backgroundBlurriness: patch.backgroundBlurriness ?? env.backgroundBlurriness ?? DEFAULT_HDR_BACKGROUND_BLUR,
      },
    });
  }

  return (
    <div className="pe-view-panel" data-editor-focus="appearance" tabIndex={-1}>
      {presetModal && (
        <PresetPickerModal
          category={presetModal}
          adminApiKey={adminApiKey}
          onClose={() => setPresetModal(null)}
        />
      )}

      <h2 className="pe-workspace-heading">{t("settingsPanel.appearance")}</h2>

      <ViewGroup title={t("settingsPanel.environment")}>
        <ControlRow label={t("settingsPanel.hdr")}>
          <select
            className="pe-view-select"
            disabled={environmentCatalog.loading}
            value={environmentId}
            onChange={(e) => updateEnvironment({ environmentId: e.target.value || null })}
          >
            <option value="">{t("settingsPanel.environments.none")}</option>
            {!selectedEnvironmentAvailable && <option value={environmentId}>{t("settingsPanel.environmentUnavailable", { id: environmentId })}</option>}
            {readyEnvironments.map((environment) => <option key={environment.id} value={environment.id}>{environment.name}</option>)}
          </select>
        </ControlRow>
        {environmentCatalog.error && <small className="pe-error">{t("settingsPanel.environmentLoadFailed")}</small>}
        {!selectedEnvironmentAvailable && <small className="pe-error">{t("settingsPanel.environmentSelectionUnavailable")}</small>}
        <ToggleRow
          checked={env.showBackground !== false}
          label={t("settingsPanel.background")}
          disabled={!environmentId || !selectedEnvironmentAvailable}
          onChange={(checked) => updateEnvironment({ showBackground: checked })}
        />
        <SliderRow
          disabled={!hdrBackgroundVisible}
          label={t("settingsPanel.blur")}
          max="1"
          min="0"
          step="0.05"
          value={hdrBlur}
          valueLabel={`${Math.round(hdrBlur * 100)}%`}
          onChange={(value) => updateEnvironment({ backgroundBlurriness: clamp(value, 0, 1) })}
        />
      </ViewGroup>

      <ViewGroup
        title={t("settingsPanel.floor")}
        action={
          <EditorIconButton aria-label={t("settingsPanel.browseFloorPresets")} tooltip={t("settingsPanel.browseFloorPresets")} onClick={() => setPresetModal("floor")}>
            <Library size={14} strokeWidth={1.9} />
          </EditorIconButton>
        }
      >
        <ToggleRow
          checked={floor.visible !== false}
          label={t("settingsPanel.floor")}
          onChange={(checked) => updateSection("floorConfig", { visible: checked })}
        />
        {floor.visible !== false && (
          <ControlRow label={t("settingsPanel.color")}>
            <div className="pe-view-color-control">
              <input
                aria-label={t("settingsPanel.floorColor")}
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
        title={t("settingsPanel.lighting")}
        action={
          <EditorIconButton aria-label={t("settingsPanel.browseLightingPresets")} tooltip={t("settingsPanel.browseLightingPresets")} onClick={() => setPresetModal("lighting")}>
            <Library size={14} strokeWidth={1.9} />
          </EditorIconButton>
        }
      >
        <SliderRow
          label={t("settingsPanel.ambient")}
          max="2"
          min="0"
          step="0.05"
          value={lighting.ambientIntensity ?? 0.6}
          valueLabel={`${((lighting.ambientIntensity ?? 0.6) * 100).toFixed(0)}%`}
          onChange={(value) => updateSection("lightingConfig", { ambientIntensity: value })}
        />
        <SliderRow
          label={t("settingsPanel.keyLight")}
          max="3"
          min="0"
          step="0.05"
          value={lighting.dirIntensity ?? 1.0}
          valueLabel={`${((lighting.dirIntensity ?? 1.0) * 100).toFixed(0)}%`}
          onChange={(value) => updateSection("lightingConfig", { dirIntensity: value })}
        />
        <ToggleRow
          checked={lighting.shadowEnabled !== false}
          label={t("settingsPanel.shadows")}
          onChange={(checked) => updateSection("lightingConfig", { shadowEnabled: checked })}
        />
      </ViewGroup>

      <h2 className="pe-workspace-heading" data-editor-focus="experience" tabIndex={-1}>{t("settingsPanel.experience")}</h2>

      <ViewGroup title={t("settingsPanel.publicViewMode")}>
        <div className="pe-view-segment" role="radiogroup" aria-label={t("settingsPanel.publicViewMode")}>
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
                {t(mode.labelKey)}
              </button>
            );
          })}
        </div>
      </ViewGroup>

      <ViewGroup
        title={t("settingsPanel.camera")}
        action={
          <>
            <EditorIconButton
              aria-label={t("settingsPanel.setCurrentViewAsDefault")}
              tooltip={t("settingsPanel.setCurrentViewAsDefault")}
              onClick={setCameraViewFromCurrent}
              disabled={!currentCameraState?.position}
            >
              <Camera size={14} strokeWidth={2} />
            </EditorIconButton>
            <EditorIconButton
              aria-label={t("settingsPanel.resetToAutoFit")}
              tooltip={t("settingsPanel.resetToAutoFit")}
              onClick={resetCameraViewToAutoFit}
              disabled={!camera.position}
            >
              <RotateCcw size={14} strokeWidth={2} />
            </EditorIconButton>
          </>
        }
      >
        <SliderRow
          label={t("settingsPanel.fov")}
          max="90"
          min="20"
          step="1"
          value={camera.fov ?? 45}
          valueLabel={`${camera.fov ?? 45}deg`}
          onChange={(value) => updateSection("cameraConfig", { fov: parseInt(value, 10) })}
        />
        <SliderRow
          label={t("settingsPanel.minZoom")}
          max={Math.max(MIN_ZOOM_LIMIT, maxZoom - ZOOM_GAP)}
          min={MIN_ZOOM_LIMIT}
          step="0.1"
          value={minZoom}
          valueLabel={minZoom.toFixed(1)}
          onChange={(value) => updateZoomLimit("minDistance", value)}
        />
        <SliderRow
          label={t("settingsPanel.maxZoom")}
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
