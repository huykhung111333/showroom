import { useTranslation } from "react-i18next";
import { InfoHint } from "../AdminCommon";
import { Field, NumberField, PublishReadinessSummary } from "./InspectorFields";
import { useDebouncedCommit } from "./useDebouncedCommit";
import { DraftRevisionHistory } from "./DraftRevisionHistory";
import {
  EXTERIOR_MOTION_MODES,
  EXTERIOR_PRESETS,
  EXTERIOR_TIMES_OF_DAY,
  normalizeExteriorConfig,
} from "../../showroom-v2/windowExteriorConfig";

/**
 * X3 (MAINT-001): the right inspector's "nothing selected" panel (showroom
 * identity, space, floor, environment, publish readiness), extracted
 * verbatim out of ShowroomEditorPage.jsx — no behavior change, just moved.
 * See tasks/plan.md Phase 6 for the full X3 sequencing notes.
 */
export function ShowroomInspector({
  checklist,
  checklistLoading,
  config,
  environmentConfig,
  environmentSummary,
  environments,
  onConfig,
  onEnvironment,
  onExterior,
  onRoom,
  onChecklistIssue,
  roomSummary,
  selectedEnvironment,
  showroomId,
  adminApiKey,
  draftVersion,
  isDirty,
  onRestoreDraftRevision,
}) {
  const { t } = useTranslation("showroomEditor");
  const [floorRoughnessDraft, handleFloorRoughnessChange] = useDebouncedCommit(
    config.roomConfig?.floorRoughness ?? 0.9,
    (value) => onRoom({ floorRoughness: value }),
  );
  const environmentPreviewUrl = selectedEnvironment?.hdrAsset?.previewImage?.publicUrl ?? null;
  const exteriorConfig = normalizeExteriorConfig(config.exteriorConfig);
  return (
    <div className="v2-showroom-inspector">
      <section className="v2-inspector-card v2-inspector-card--primary">
        <header>
          <span>
            <strong>{t("showroomInspector.overview")}</strong>
            <small>{config.slug || t("showroomInspector.nameAndSlug")}</small>
          </span>
        </header>
        <Field label={t("showroomInspector.name")} value={config.name} onChange={(name) => onConfig({ name })} />
        <Field label={t("showroomInspector.slug")} value={config.slug} onChange={(slug) => onConfig({ slug })} />
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>{t("showroomInspector.space")}</strong>
            <small>{roomSummary}</small>
          </span>
        </header>
        <label className="v2-prop-group">
          <span>
            {t("showroomInspector.spaceType")}
            <InfoHint text={t("showroomInspector.spaceTypeHint")} />
          </span>
          <select name="space-type" value={config.spaceType ?? "INFINITE_STUDIO"} onChange={(event) => onConfig({ spaceType: event.target.value })}>
            <option value="INFINITE_STUDIO">{t("showroomInspector.infiniteStudio")}</option>
            <option value="BOUNDED_ROOM">{t("showroomInspector.boundedRoom")}</option>
          </select>
        </label>
        {config.spaceType === "BOUNDED_ROOM" ? (
          <>
            <div className="v2-compact-field-grid">
              <NumberField label={t("showroomInspector.width")} min={1} value={config.roomConfig?.width ?? 12} onChange={(width) => onRoom({ width })} />
              <NumberField label={t("showroomInspector.depth")} min={1} value={config.roomConfig?.depth ?? 12} onChange={(depth) => onRoom({ depth })} />
              <NumberField label={t("showroomInspector.height")} min={1} value={config.roomConfig?.height ?? 4} onChange={(height) => onRoom({ height })} />
            </div>
            <label className="v2-toggle v2-toggle--compact">
              <input
                type="checkbox"
                name="show-walls"
                checked={config.roomConfig?.wallsVisible !== false}
                onChange={(event) => onRoom({ wallsVisible: event.target.checked })}
              />
              {t("showroomInspector.showWalls")}
              <InfoHint text={t("showroomInspector.showWallsHint")} />
            </label>
          </>
        ) : (
          <>
            <div className="v2-compact-field-grid">
              <NumberField
                label={t("showroomInspector.visitorRadius")}
                min={0.5}
                value={config.roomConfig?.visitorRadius ?? 50}
                onChange={(visitorRadius) => onRoom({ visitorRadius })}
                hint={t("showroomInspector.visitorRadiusHint")}
              />
              <NumberField
                label={t("showroomInspector.workspaceRadius")}
                min={0.5}
                value={config.roomConfig?.workspaceRadius ?? 80}
                onChange={(workspaceRadius) => onRoom({ workspaceRadius })}
                hint={t("showroomInspector.workspaceRadiusHint")}
              />
            </div>
            <label className="v2-prop-group">
              <span>
                {t("showroomInspector.visitorAreaShape")}
                <InfoHint text={t("showroomInspector.visitorAreaShapeHint")} />
              </span>
              <select
                name="visitor-area-shape"
                value={config.roomConfig?.visitorShape ?? "square"}
                onChange={(event) => onRoom({ visitorShape: event.target.value })}
              >
                <option value="square">{t("showroomInspector.square")}</option>
                <option value="circle">{t("showroomInspector.circle")}</option>
              </select>
            </label>
          </>
        )}
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>{t("showroomInspector.floor")}</strong>
            <small>{config.roomConfig?.floorPattern === "grid" ? t("showroomInspector.gridLines") : t("showroomInspector.solidColor")}</small>
          </span>
        </header>
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            name="show-floor"
            checked={config.roomConfig?.floorVisible !== false}
            onChange={(event) => onRoom({ floorVisible: event.target.checked })}
          />
          {t("showroomInspector.showFloor")}
          <InfoHint text={t("showroomInspector.showFloorHint")} />
        </label>
        <label className="v2-prop-group v2-color-row">
          <span>{t("showroomInspector.floorColor")}</span>
          <input
            type="color"
            name="floor-color"
            value={config.roomConfig?.floorColor ?? "#ffffff"}
            onChange={(event) => onRoom({ floorColor: event.target.value })}
          />
        </label>
        <label className="v2-prop-group">
          <span>
            {t("showroomInspector.finish")}
            <InfoHint text={t("showroomInspector.finishHint")} />
          </span>
          <input
            type="range" min={0} max={1} step={0.05}
            name="floor-roughness"
            value={floorRoughnessDraft}
            onChange={(event) => handleFloorRoughnessChange(Number(event.target.value))}
          />
        </label>
        <label className="v2-prop-group">
          <span>{t("showroomInspector.pattern")}</span>
          <select
            name="floor-pattern"
            value={config.roomConfig?.floorPattern === "grid" ? "grid" : "solid"}
            onChange={(event) => onRoom({ floorPattern: event.target.value })}
          >
            <option value="solid">{t("showroomInspector.solidColor")}</option>
            <option value="grid">{t("showroomInspector.gridLines")}</option>
          </select>
        </label>
        {config.roomConfig?.floorPattern === "grid" && (
          <div className="v2-compact-field-grid">
            <label className="v2-prop-group v2-color-row">
              <span>{t("showroomInspector.gridColor")}</span>
              <input
                type="color"
                name="floor-grid-color"
                value={config.roomConfig?.floorGridColor ?? "#64748b"}
                onChange={(event) => onRoom({ floorGridColor: event.target.value })}
              />
            </label>
            <NumberField
              label={t("showroomInspector.cellSize")}
              min={0.1}
              step={0.1}
              value={config.roomConfig?.floorGridSize ?? 1}
              onChange={(floorGridSize) => onRoom({ floorGridSize })}
            />
          </div>
        )}
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>{t("showroomInspector.environment")}</strong>
            <small>{environmentSummary}</small>
          </span>
        </header>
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
            {environmentPreviewUrl ? (
              <img src={environmentPreviewUrl} alt={t("showroomInspector.environmentPreviewAlt", { name: selectedEnvironment.name })} />
            ) : (
              <div className="v2-environment-preview__fallback" aria-hidden="true">HDR</div>
            )}
            <span>
              <strong>{selectedEnvironment.name}</strong>
              <small>{environmentPreviewUrl ? t("showroomInspector.environmentPreviewReady") : t("showroomInspector.environmentPreviewUnavailable")}</small>
            </span>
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
        <div className="v2-compact-field-grid">
          <NumberField
            label={t("showroomInspector.intensity")}
            min={0} max={3}
            value={environmentConfig.intensity ?? 1}
            step={0.05}
            disabled={!selectedEnvironment}
            onChange={(intensity) => onEnvironment({ intensity })}
            hint={t("showroomInspector.intensityHint")}
          />
          <NumberField
            label={t("showroomInspector.blur")}
            min={0} max={1}
            value={environmentConfig.backgroundBlurriness ?? 0.35}
            step={0.05}
            disabled={!selectedEnvironment}
            onChange={(backgroundBlurriness) => onEnvironment({ backgroundBlurriness })}
            hint={t("showroomInspector.blurHint")}
          />
        </div>
      </section>

      <section className="v2-inspector-card">
        <header>
          <span>
            <strong>{t("showroomInspector.windowExterior")}</strong>
            <small>{t(`showroomInspector.exteriorPreset.${exteriorConfig.preset}`)} · {t(`showroomInspector.exteriorTime.${exteriorConfig.timeOfDay}`)}</small>
          </span>
        </header>
        <label className="v2-toggle v2-toggle--compact">
          <input
            type="checkbox"
            name="window-exterior-enabled"
            checked={exteriorConfig.enabled}
            onChange={(event) => onExterior({ enabled: event.target.checked })}
          />
          {t("showroomInspector.showWindowExterior")}
          <InfoHint text={t("showroomInspector.showWindowExteriorHint")} />
        </label>
        <label className="v2-prop-group">
          <span>{t("showroomInspector.exteriorPresetLabel")}</span>
          <select
            name="window-exterior-preset"
            value={exteriorConfig.preset}
            disabled={!exteriorConfig.enabled}
            onChange={(event) => onExterior({ preset: event.target.value })}
          >
            {EXTERIOR_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>{t(`showroomInspector.exteriorPreset.${preset.labelKey}`)}</option>
            ))}
          </select>
        </label>
        <fieldset className="v2-exterior-time-grid" disabled={!exteriorConfig.enabled}>
          <legend>{t("showroomInspector.exteriorTimeLabel")}</legend>
          {EXTERIOR_TIMES_OF_DAY.map((time) => (
            <button
              key={time.id}
              type="button"
              className={time.id === exteriorConfig.timeOfDay ? "is-active" : ""}
              aria-pressed={time.id === exteriorConfig.timeOfDay}
              onClick={() => onExterior({ timeOfDay: time.id })}
            >
              {t(`showroomInspector.exteriorTime.${time.labelKey}`)}
            </button>
          ))}
        </fieldset>
        <div className="v2-compact-field-grid">
          <label className="v2-prop-group">
            <span>{t("showroomInspector.exteriorMotion")}</span>
            <select
              name="window-exterior-motion"
              value={exteriorConfig.motion}
              disabled={!exteriorConfig.enabled}
              onChange={(event) => onExterior({ motion: event.target.value })}
            >
              {EXTERIOR_MOTION_MODES.map((motion) => (
                <option key={motion.id} value={motion.id}>{t(`showroomInspector.exteriorMotionMode.${motion.labelKey}`)}</option>
              ))}
            </select>
          </label>
          <NumberField
            label={t("showroomInspector.exteriorMotionSpeed")}
            min={0}
            max={1}
            step={0.05}
            disabled={!exteriorConfig.enabled || exteriorConfig.motion === "still"}
            value={exteriorConfig.motionSpeed}
            onChange={(motionSpeed) => onExterior({ motionSpeed })}
          />
          <NumberField
            label={t("showroomInspector.exteriorRotation")}
            min={-180}
            max={180}
            step={5}
            disabled={!exteriorConfig.enabled}
            value={exteriorConfig.rotation}
            onChange={(rotation) => onExterior({ rotation })}
          />
          <NumberField
            label={t("showroomInspector.exteriorHorizon")}
            min={-2}
            max={2}
            step={0.1}
            disabled={!exteriorConfig.enabled}
            value={exteriorConfig.horizon}
            onChange={(horizon) => onExterior({ horizon })}
          />
        </div>
      </section>

      <section id="showroom-publish-readiness" className={`v2-inspector-card v2-inspector-card--${checklist?.valid && !checklist?.stale ? "success" : "warning"}`}>
        <header>
          <span>
            <strong>{t("showroomInspector.publishReadiness")}</strong>
            <small>{checklistLoading ? t("showroomInspector.checkingEllipsis") : checklist?.stale ? t("publishReadiness.needsValidation") : checklist?.valid ? t("showroomInspector.readyToPublish") : t("showroomInspector.blockingIssuesCount", { count: checklist?.errors?.length ?? 0 })}</small>
          </span>
        </header>
        <PublishReadinessSummary checklist={checklist} loading={checklistLoading} onIssueSelect={onChecklistIssue} />
      </section>
      <DraftRevisionHistory
        adminApiKey={adminApiKey}
        draftVersion={draftVersion}
        isDirty={isDirty}
        onRestore={onRestoreDraftRevision}
        showroomId={showroomId}
      />
    </div>
  );
}
