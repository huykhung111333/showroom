import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, ChevronDown, Library, RotateCcw } from "lucide-react";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { DEFAULT_HDR_BACKGROUND_BLUR } from "../../viewer/environmentDisplay";
import { resolveZoomLimits, resolveZoomOutMode } from "../../viewer/viewerConfig";
import { normalizeExperienceCameraSafety } from "../../canvas/experienceCameraSafety";
import { normalizeProductExperienceTransform } from "../../canvas/productExperienceTransform";
import {
  createProductLightingPreset,
  normalizeProductLightingConfig,
  PRODUCT_LIGHTING_PRESENTATIONS,
  PRODUCT_SUN_LIMITS,
  PRODUCT_SUN_PRESETS,
} from "../../canvas/productLighting";
import { PresetPickerModal } from "./PresetPickerModal";
import { EditorIconButton } from "./EditorIconButton";
import { ExperienceRoomPicker } from "./ExperienceRoomPicker";
import { loadAdminEnvironments } from "../adminApi";
import { InfoHint } from "../AdminCommon";
import { DEFAULT_SOLID_PRODUCT_BACKGROUND_COLOR, PRODUCT_BACKGROUND_MODES } from "../../../../shared/productBackgroundConfig.js";

const VIEW_MODES = [
  { value: "orbit", labelKey: "settingsPanel.viewModes.orbit" },
  { value: "showcase", labelKey: "settingsPanel.viewModes.showcase" },
  { value: "experience", labelKey: "settingsPanel.viewModes.experience" },
];

const DEFAULT_MIN_ZOOM = 0.5;
const DEFAULT_MAX_ZOOM = 50;
const MIN_ZOOM_LIMIT = 0.1;
const MAX_ZOOM_LIMIT = 100;
const ZOOM_GAP = 0.1;

export function SettingsPanel({ adminApiKey, onNavigate, workspace = "appearance" }) {
  const { t } = useTranslation("editor");
  const draftConfig = useProductEditorStore((s) => s.draftConfig);
  const updateConfig = useProductEditorStore((s) => s.updateConfig);
  const experienceTransformTool = useProductEditorStore((s) => s.experienceTransformTool);
  const setExperienceTransformTool = useProductEditorStore((s) => s.setExperienceTransformTool);
  const experienceCameraSafetyStatus = useProductEditorStore((s) => s.experienceCameraSafetyStatus);
  const currentCameraState = useProductEditorStore((s) => s.currentCameraState);
  const modelFrame = useProductEditorStore((s) => s.modelFrame);
  const [presetModal, setPresetModal] = useState(null);
  const [environmentCatalog, setEnvironmentCatalog] = useState({ loading: true, items: [], error: false });
  const [roomPickerOpen, setRoomPickerOpen] = useState(false);

  useEffect(() => {
    if (workspace !== "appearance") return undefined;
    const controller = new AbortController();
    loadAdminEnvironments(adminApiKey, { status: "PUBLIC", signal: controller.signal })
      .then((page) => setEnvironmentCatalog({ loading: false, items: page.data, error: false }))
      .catch((error) => {
        if (error.name !== "AbortError") setEnvironmentCatalog({ loading: false, items: [], error: true });
      });
    return () => controller.abort();
  }, [adminApiKey, workspace]);

  function updateSection(section, patch) {
    updateConfig({ [section]: { ...(draftConfig[section] ?? {}), ...patch } });
  }

  function updateLighting(patch) {
    const current = normalizeProductLightingConfig(draftConfig.lightingConfig);
    const next = {
      ...current,
      ...patch,
      sun: patch.sun ? { ...current.sun, ...patch.sun } : current.sun,
    };
    updateConfig({
      lightingConfig: normalizeProductLightingConfig(next),
    });
  }

  function setLightingPresentation(presentation) {
    updateConfig({
      lightingConfig: createProductLightingPreset(presentation),
    });
  }

  function setCameraViewFromCurrent() {
    if (!currentCameraState?.position) return;
    updateSection("cameraConfig", { position: currentCameraState.position, target: currentCameraState.target });
  }

  function resetCameraViewToAutoFit() {
    updateSection("cameraConfig", { position: null, target: null });
  }

  const env = draftConfig.environmentConfig ?? {};
  const background = draftConfig.backgroundConfig ?? { mode: PRODUCT_BACKGROUND_MODES.LEGACY };
  const environmentId = env.environmentId ?? env.id ?? "";
  const readyEnvironments = useMemo(
    () => environmentCatalog.items.filter((item) => item.status === "PUBLIC" && item.hdrReady === true && item.hdrPublicUrl),
    [environmentCatalog.items],
  );
  const selectedEnvironmentAvailable = !environmentId || readyEnvironments.some((item) => item.id === environmentId);
  const floor = draftConfig.floorConfig ?? {};
  const lighting = normalizeProductLightingConfig(draftConfig.lightingConfig);
  const isShowcase = (draftConfig.viewMode ?? "orbit") === "showcase";
  const isExperience = (draftConfig.viewMode ?? "orbit") === "experience";
  const activeViewMode = draftConfig.viewMode ?? "orbit";
  const solidBackground = background.mode === PRODUCT_BACKGROUND_MODES.SOLID && !isExperience;
  const isDaylight = lighting.presentation === PRODUCT_LIGHTING_PRESENTATIONS.DAYLIGHT;
  const camera = draftConfig.cameraConfig ?? {};
  const hdrBackgroundVisible = Boolean(environmentId) && selectedEnvironmentAvailable && env.showBackground !== false;
  const hdrBlur = clamp(Number(env.backgroundBlurriness ?? DEFAULT_HDR_BACKGROUND_BLUR), 0, 1);
  const minZoom = normalizeZoom(camera.minDistance, DEFAULT_MIN_ZOOM);
  const zoomOutMode = resolveZoomOutMode(camera);
  const maxZoom = resolveZoomLimits(camera, modelFrame).maxDistance;
  const experienceRoomAsset = draftConfig.experienceConfig?.roomAsset;
  const experienceRoomId = draftConfig.experienceConfig?.roomAssetId;
  const experienceRoomName = experienceRoomAsset?.name ?? experienceRoomId;
  const experienceCameraSafety = normalizeExperienceCameraSafety(draftConfig.experienceConfig?.cameraSafety);
  const experienceProductTransform = normalizeProductExperienceTransform(draftConfig.experienceConfig?.productTransform);
  const experienceTransformKey = {
    translate: "position",
    rotate: "rotation",
    scale: "scale",
  }[experienceTransformTool] ?? "position";
  const showAppearance = workspace === "appearance";
  const showView = workspace === "view";

  function updateZoomLimit(key, rawValue) {
    const value = normalizeZoom(rawValue, key === "minDistance" ? DEFAULT_MIN_ZOOM : DEFAULT_MAX_ZOOM);
    if (key === "minDistance") {
      const nextMin = clamp(value, MIN_ZOOM_LIMIT, Math.max(MIN_ZOOM_LIMIT, maxZoom - ZOOM_GAP));
      const nextMax = Math.max(maxZoom, nextMin + ZOOM_GAP);
      updateSection("cameraConfig", zoomOutMode === "auto"
        ? { minDistance: roundZoom(nextMin) }
        : { minDistance: roundZoom(nextMin), maxDistance: roundZoom(nextMax), zoomOutMode: "manual" });
      return;
    }

    const nextMax = clamp(value, Math.min(MAX_ZOOM_LIMIT, minZoom + ZOOM_GAP), MAX_ZOOM_LIMIT);
    const nextMin = Math.min(minZoom, nextMax - ZOOM_GAP);
    updateSection("cameraConfig", { minDistance: roundZoom(nextMin), maxDistance: roundZoom(nextMax), zoomOutMode: "manual" });
  }

  function setAutomaticZoomOut(enabled) {
    if (!enabled) {
      updateSection("cameraConfig", { maxDistance: roundZoom(maxZoom), zoomOutMode: "manual" });
      return;
    }
    const { maxDistance, ...withoutManualLimit } = camera;
    void maxDistance;
    updateConfig({ cameraConfig: { ...withoutManualLimit, zoomOutMode: "auto" } });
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

  function updateExperienceTransform(key, index, value) {
    const current = experienceProductTransform;
    const next = Array.isArray(current[key]) ? [...current[key]] : (key === "scale" ? [1, 1, 1] : [0, 0, 0]);
    const numeric = Number(value);
    next[index] = key === "rotation" ? numeric * Math.PI / 180 : numeric;
    updateConfig({ experienceConfig: { ...draftConfig.experienceConfig, productTransform: { ...current, [key]: next } } });
  }

  function updateBackground(mode, color = background.color ?? DEFAULT_SOLID_PRODUCT_BACKGROUND_COLOR) {
    updateConfig({
      backgroundConfig: mode === PRODUCT_BACKGROUND_MODES.SOLID
        ? { mode, color }
        : { mode: PRODUCT_BACKGROUND_MODES.LEGACY },
    });
  }

  function updateExperienceGroundingMode(groundingMode) {
    updateConfig({ experienceConfig: {
      ...draftConfig.experienceConfig,
      productTransform: { ...experienceProductTransform, groundingMode },
    } });
  }

  function updateExperienceCameraSafety(patch) {
    const current = normalizeExperienceCameraSafety(draftConfig.experienceConfig?.cameraSafety);
    updateConfig({ experienceConfig: {
      ...draftConfig.experienceConfig,
      cameraSafety: { ...current, ...patch, custom: { ...current.custom, ...(patch.custom ?? {}) } },
    } });
  }

  function selectExperienceRoom(asset) {
    updateConfig({
      experienceConfig: {
        roomAssetId: asset.id,
        // This response-only URL is removed by the snapshot write normalizer.
        roomAsset: { id: asset.id, name: asset.name ?? asset.key ?? asset.id },
        roomUrl: asset.publicUrl ?? null,
        productTransform: draftConfig.experienceConfig?.productTransform
          ? experienceProductTransform
          : { groundingMode: "auto", position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
        cameraSafety: draftConfig.experienceConfig?.cameraSafety ?? normalizeExperienceCameraSafety(),
      },
    });
  }

  return (
    <div className="pe-view-panel" data-editor-focus={showView ? "view" : "appearance"} tabIndex={-1}>
      {presetModal && (
        <PresetPickerModal
          category={presetModal}
          adminApiKey={adminApiKey}
          onClose={() => setPresetModal(null)}
        />
      )}
      <ExperienceRoomPicker
        adminApiKey={adminApiKey}
        onClose={() => setRoomPickerOpen(false)}
        onManageLibrary={() => onNavigate?.("/admin/assets?tags=PRODUCT_EXPERIENCE_ROOM")}
        onSelect={selectExperienceRoom}
        open={roomPickerOpen}
        selectedAssetId={draftConfig.experienceConfig?.roomAssetId}
      />

      {showAppearance && <ViewGroup title={t("settingsPanel.quickSetup")}>
        <ControlRow label={<span className="pe-view-row__label-hint">{t("settingsPanel.backgroundMode")}<InfoHint text={t(`settingsPanel.backgroundModeHints.${isExperience ? "experience" : solidBackground ? "solid" : "legacy"}`)} /></span>}>
          <select
            className="pe-view-select"
            disabled={isExperience}
            value={background.mode}
            onChange={(event) => updateBackground(event.target.value)}
          >
            <option value={PRODUCT_BACKGROUND_MODES.LEGACY}>{t("settingsPanel.backgroundModes.legacy")}</option>
            <option value={PRODUCT_BACKGROUND_MODES.SOLID}>{t("settingsPanel.backgroundModes.solid")}</option>
          </select>
        </ControlRow>
        {solidBackground && <ControlRow label={t("settingsPanel.backgroundColor")}>
          <div className="pe-view-color-control">
            <input
              aria-label={t("settingsPanel.backgroundColor")}
              type="color"
              value={background.color ?? DEFAULT_SOLID_PRODUCT_BACKGROUND_COLOR}
              onChange={(event) => updateBackground(PRODUCT_BACKGROUND_MODES.SOLID, event.target.value)}
            />
            <code>{background.color ?? DEFAULT_SOLID_PRODUCT_BACKGROUND_COLOR}</code>
          </div>
        </ControlRow>}
        <ControlRow label={<span className="pe-view-row__label-hint">{t("settingsPanel.hdr")}<InfoHint text={t("settingsPanel.hdrHint")} /></span>}>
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
          disabled={solidBackground || !environmentId || !selectedEnvironmentAvailable}
          onChange={(checked) => updateEnvironment({ showBackground: checked })}
        />
        <SliderRow
          disabled={solidBackground || !hdrBackgroundVisible}
          label={t("settingsPanel.blur")}
          max="1"
          min="0"
          step="0.05"
          value={hdrBlur}
          valueLabel={`${Math.round(hdrBlur * 100)}%`}
          onChange={(value) => updateEnvironment({ backgroundBlurriness: clamp(value, 0, 1) })}
        />
        <ToggleRow
          checked={!solidBackground && floor.visible !== false}
          label={<span className="pe-view-row__label-hint">{t("settingsPanel.floor")}{solidBackground && <InfoHint text={t("settingsPanel.floorHiddenInSolid")} />}</span>}
          disabled={solidBackground}
          onChange={(checked) => updateSection("floorConfig", { visible: checked })}
        />
      </ViewGroup>}

      {showAppearance && <>
      <ViewGroup title={t("settingsPanel.lighting")}>
        <ControlRow label={t("settingsPanel.presentation")}>
          <div className="pe-view-segment" role="group" aria-label={t("settingsPanel.presentation")}>
            {[PRODUCT_LIGHTING_PRESENTATIONS.STUDIO, PRODUCT_LIGHTING_PRESENTATIONS.DAYLIGHT].map((presentation) => {
              const active = lighting.presentation === presentation;
              return (
                <button
                  key={presentation}
                  type="button"
                  className={active ? "is-active" : ""}
                  aria-pressed={active}
                  aria-describedby={presentation === PRODUCT_LIGHTING_PRESENTATIONS.DAYLIGHT && isShowcase ? "product-daylight-unavailable" : undefined}
                  disabled={presentation === PRODUCT_LIGHTING_PRESENTATIONS.DAYLIGHT && isShowcase}
                  onClick={() => setLightingPresentation(presentation)}
                >
                  {t(`settingsPanel.presentations.${presentation}`)}
                </button>
              );
            })}
          </div>
        </ControlRow>
        {isShowcase && <p className="pe-muted" id="product-daylight-unavailable">{t("settingsPanel.daylightUnavailableInShowcase")}</p>}
      </ViewGroup>
      <ViewGroup
        title={t("settingsPanel.fineTuneLighting")}
        collapsible
        defaultOpen={false}
        action={
          <>
            <EditorIconButton aria-label={t("settingsPanel.browseFloorPresets")} tooltip={t("settingsPanel.browseFloorPresets")} onClick={() => setPresetModal("floor")}>
              <Library size={14} strokeWidth={1.9} />
            </EditorIconButton>
            <EditorIconButton aria-label={t("settingsPanel.browseLightingPresets")} tooltip={t("settingsPanel.browseLightingPresets")} onClick={() => setPresetModal("lighting")}>
              <Library size={14} strokeWidth={1.9} />
            </EditorIconButton>
          </>
        }
      >
        {lighting.presentation === PRODUCT_LIGHTING_PRESENTATIONS.DAYLIGHT && (
          <>
            <ControlRow label={t("settingsPanel.sunPresets")}>
              <div className="pe-view-three-up" role="group" aria-label={t("settingsPanel.sunPresets")}>
                {Object.entries(PRODUCT_SUN_PRESETS).map(([name, sun]) => (
                  <button key={name} type="button" onClick={() => updateLighting({ sun })}>
                    {t(`settingsPanel.sun.${name.toLowerCase()}`)}
                  </button>
                ))}
              </div>
            </ControlRow>
            <ControlRow label={t("settingsPanel.sunAzimuth")}>
              <input
                className="pe-view-select"
                max={PRODUCT_SUN_LIMITS.maxAzimuthDegrees}
                min={PRODUCT_SUN_LIMITS.minAzimuthDegrees}
                onChange={(event) => updateLighting({ sun: { azimuthDegrees: Number(event.target.value) } })}
                step="1"
                type="number"
                value={lighting.sun.azimuthDegrees}
              />
            </ControlRow>
            <ControlRow label={t("settingsPanel.sunElevation")}>
              <input
                className="pe-view-select"
                max={PRODUCT_SUN_LIMITS.maxElevationDegrees}
                min={PRODUCT_SUN_LIMITS.minElevationDegrees}
                onChange={(event) => updateLighting({ sun: { elevationDegrees: Number(event.target.value) } })}
                step="1"
                type="number"
                value={lighting.sun.elevationDegrees}
              />
            </ControlRow>
          </>
        )}
        {!solidBackground && floor.visible !== false && (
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
        <SliderRow
          label={t("settingsPanel.ambient")}
          max="2"
          min="0"
          step="0.05"
          value={lighting.ambientIntensity}
          valueLabel={`${(lighting.ambientIntensity * 100).toFixed(0)}%`}
          onChange={(value) => updateLighting({ ambientIntensity: value })}
        />
        <SliderRow
          label={t("settingsPanel.keyLight")}
          max="3"
          min="0"
          step="0.05"
          value={lighting.dirIntensity}
          valueLabel={`${(lighting.dirIntensity * 100).toFixed(0)}%`}
          onChange={(value) => updateLighting({ dirIntensity: value })}
        />
        <SliderRow
          label={t("settingsPanel.fillLight")}
          max="2"
          min="0"
          step="0.05"
          value={lighting.fillIntensity}
          valueLabel={`${(lighting.fillIntensity * 100).toFixed(0)}%`}
          onChange={(value) => updateLighting({ fillIntensity: value })}
        />
        <ToggleRow
          checked={lighting.shadowEnabled}
          label={t("settingsPanel.shadows")}
          onChange={(checked) => updateLighting({ shadowEnabled: checked })}
        />
      </ViewGroup>
      </>}

      {showView && <>
      <ViewGroup title={t("settingsPanel.publicViewMode")}>
        <div className="pe-view-segment" role="group" aria-label={t("settingsPanel.publicViewMode")}>
          {VIEW_MODES.map((mode) => {
            const active = activeViewMode === mode.value;
            return (
              <button
                key={mode.value}
                type="button"
                className={active ? "is-active" : ""}
                aria-pressed={active}
                aria-describedby={mode.value === "showcase" && isDaylight ? "product-showcase-unavailable" : undefined}
                disabled={mode.value === "showcase" && isDaylight}
                onClick={() => updateConfig({
                  viewMode: mode.value,
                  ...(mode.value === "experience" ? {} : { experienceConfig: null }),
                })}
              >
                {t(mode.labelKey)}
              </button>
            );
          })}
        </div>
        <p className="pe-muted">{t(`settingsPanel.viewModeDescriptions.${activeViewMode}`)}</p>
        {isDaylight && (
          <p className="pe-muted" id="product-showcase-unavailable">{t("settingsPanel.showcaseUnavailableInDaylight")}</p>
        )}
      </ViewGroup>

      {isExperience && <ViewGroup title={t("settingsPanel.experienceRoom")}>
        {experienceRoomId ? (
          <>
            <div className="pe-experience-room-summary">
              <span>
                <small>{t("settingsPanel.selectedRoom")}</small>
                <strong title={experienceRoomName}>{experienceRoomName}</strong>
              </span>
              <button className="pe-btn" onClick={() => setRoomPickerOpen(true)} type="button">{t("settingsPanel.changeRoom")}</button>
            </div>
            <p className="pe-muted">{t("settingsPanel.roomHint")}</p>
          </>
        ) : (
          <>
            <p className="pe-muted">{t("settingsPanel.roomHint")}</p>
            <button className="pe-btn pe-experience-room-select" onClick={() => setRoomPickerOpen(true)} type="button">{t("settingsPanel.chooseRoom")}</button>
            <p className="pe-error">{t("settingsPanel.roomRequired")}</p>
          </>
        )}
      </ViewGroup>}

      {isExperience && experienceRoomId && (
        <ViewGroup title={t("settingsPanel.productPlacement")}>
          <ControlRow label={t("settingsPanel.grounding")}>
            <select className="pe-view-select" value={experienceProductTransform.groundingMode} onChange={(event) => updateExperienceGroundingMode(event.target.value)}>
              <option value="auto">{t("settingsPanel.groundingModes.auto")}</option>
              <option value="manual">{t("settingsPanel.groundingModes.manual")}</option>
            </select>
          </ControlRow>
          {experienceProductTransform.groundingMode === "auto" && <p className="pe-muted">{t("settingsPanel.groundingAutoHint")}</p>}
          <ControlRow label={t("settingsPanel.transformTool")}>
            <div className="pe-view-three-up" role="group" aria-label={t("settingsPanel.transformTool")}>
              {["translate", "rotate", "scale"].map((tool) => (
                <button className={experienceTransformTool === tool ? "is-active" : ""} key={tool} onClick={() => setExperienceTransformTool(tool)} type="button">
                  {t(`settingsPanel.transformTools.${tool}`)}
                </button>
              ))}
            </div>
          </ControlRow>
          <ControlRow label={experienceTransformKey === "position" && experienceProductTransform.groundingMode === "auto"
            ? t("settingsPanel.transform.autoPosition")
            : t(`settingsPanel.transform.${experienceTransformKey}`)}>
            <div className="pe-view-three-up">
              {[0, 1, 2].map((index) => <label key={index} className="pe-view-field">
                <span>{["X", "Y", "Z"][index]}</span>
                <input
                  step="0.01"
                  type="number"
                  value={experienceTransformKey === "rotation"
                    ? Number(((draftConfig.experienceConfig?.productTransform?.rotation?.[index] ?? 0) * 180 / Math.PI).toFixed(3))
                    : (draftConfig.experienceConfig?.productTransform?.[experienceTransformKey]?.[index] ?? (experienceTransformKey === "scale" ? 1 : 0))}
                  onChange={(event) => updateExperienceTransform(experienceTransformKey, index, event.target.value)}
                />
              </label>)}
            </div>
          </ControlRow>
          <button
            className="pe-btn"
            onClick={() => updateConfig({ experienceConfig: {
              ...draftConfig.experienceConfig,
              productTransform: { groundingMode: experienceProductTransform.groundingMode, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
            } })}
            type="button"
          >
            {t("settingsPanel.resetTransform")}
          </button>
        </ViewGroup>
      )}

      {isExperience && experienceRoomId && (
        <ViewGroup title={t("settingsPanel.roomNavigation")}>
          <ControlRow label={t("settingsPanel.rotationLimit")}>
            <select className="pe-view-select" value={experienceCameraSafety.rotationMode} onChange={(event) => updateExperienceCameraSafety({ rotationMode: event.target.value })}>
              <option value="auto">{t("settingsPanel.rotationModes.auto")}</option>
              <option value="free">{t("settingsPanel.rotationModes.free")}</option>
              <option value="custom">{t("settingsPanel.rotationModes.custom")}</option>
            </select>
          </ControlRow>
          {experienceCameraSafety.rotationMode === "custom" && <>
            <ControlRow label={t("settingsPanel.horizontalLimit")}>
              <div className="pe-view-three-up">
                {["leftDegrees", "rightDegrees"].map((key) => <label key={key} className="pe-view-field"><span>{t(`settingsPanel.rotationFields.${key}`)}</span><input max="180" min="0" step="1" type="number" value={experienceCameraSafety.custom[key]} onChange={(event) => updateExperienceCameraSafety({ custom: { [key]: Number(event.target.value) } })} /></label>)}
              </div>
            </ControlRow>
            <ControlRow label={t("settingsPanel.verticalLimit")}>
              <div className="pe-view-three-up">
                {["minPolarDegrees", "maxPolarDegrees"].map((key) => <label key={key} className="pe-view-field"><span>{t(`settingsPanel.rotationFields.${key}`)}</span><input max="88" min="0" step="1" type="number" value={experienceCameraSafety.custom[key]} onChange={(event) => updateExperienceCameraSafety({ custom: { [key]: Number(event.target.value) } })} /></label>)}
              </div>
            </ControlRow>
          </>}
          <p className="pe-muted">{t("settingsPanel.roomNavigationHint")}</p>
          {experienceCameraSafetyStatus === "warning" && <p className="pe-warning" role="status">{t("settingsPanel.roomNavigationWarning")}</p>}
          <button className="pe-btn" onClick={() => updateExperienceCameraSafety(normalizeExperienceCameraSafety())} type="button">{t("settingsPanel.resetRoomNavigation")}</button>
        </ViewGroup>
      )}

      </>}

      {showAppearance && <ViewGroup
        key="camera"
        collapsible
        defaultOpen={false}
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
          disabled={zoomOutMode === "auto"}
          max={MAX_ZOOM_LIMIT}
          min={Math.min(MAX_ZOOM_LIMIT, minZoom + ZOOM_GAP)}
          step="0.5"
          value={maxZoom}
          valueLabel={maxZoom.toFixed(1)}
          onChange={(value) => updateZoomLimit("maxDistance", value)}
        />
        <ToggleRow
          checked={zoomOutMode === "auto"}
          label={t("settingsPanel.automaticZoomOut")}
          onChange={setAutomaticZoomOut}
        />
      </ViewGroup>}
    </div>
  );
}

function ViewGroup({ action = null, children, collapsible = false, defaultOpen = true, title }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="pe-view-group">
      <div className="pe-view-group__header">
        {collapsible ? (
          <button className="pe-view-group__toggle" type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
            <span className="pe-panel-title">{title}</span>
            <ChevronDown aria-hidden="true" className={open ? "is-open" : ""} size={14} />
          </button>
        ) : <h3 className="pe-panel-title">{title}</h3>}
        {action ? <div className="pe-view-group__action">{action}</div> : null}
      </div>
      {(!collapsible || open) && <div className="pe-view-group__body">{children}</div>}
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
