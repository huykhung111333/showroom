import { useState } from "react";
import { useTranslation } from "react-i18next";
import { InfoHint } from "../AdminCommon";
import { Field, NumberField, PanelMeta, PanelStatus, PublishReadinessSummary } from "./InspectorFields";
import { DraftRevisionHistory } from "./DraftRevisionHistory";

/**
 * The right inspector owns showroom identity, publication and structural
 * settings. Presentation controls live with Look; visitor limits live with
 * Visitor navigation, where operators use them.
 */
export function ShowroomInspector({
  checklist,
  checklistLoading,
  config,
  onConfig,
  onRoom,
  onChecklistIssue,
  roomSummary,
  showroomId,
  adminApiKey,
  draftVersion,
  isDirty,
  onRestoreDraftRevision,
}) {
  const { t } = useTranslation("showroomEditor");
  const [roomStructureOpen, setRoomStructureOpen] = useState(false);
  const [draftHistoryOpen, setDraftHistoryOpen] = useState(false);

  return (
    <div className="v2-showroom-inspector">
      <section className="v2-inspector-card v2-inspector-card--primary">
        <header>
          <span>
            <strong>{t("showroomInspector.overview")}</strong>
            <PanelMeta label={t("showroomInspector.slug")} value={config.slug || t("showroomInspector.nameAndSlug")} />
          </span>
        </header>
        <Field label={t("showroomInspector.name")} value={config.name} onChange={(name) => onConfig({ name })} />
        <Field label={t("showroomInspector.slug")} value={config.slug} onChange={(slug) => onConfig({ slug })} />
      </section>

      <section id="showroom-publish-readiness" className={`v2-inspector-card v2-inspector-card--${checklist?.valid && !checklist?.stale ? "success" : "warning"}`}>
        <header>
          <span>
            <strong>{t("showroomInspector.publishReadiness")}</strong>
            <PanelStatus tone={checklist?.valid && !checklist?.stale ? "success" : checklistLoading ? "neutral" : "warning"}>
              {t("inspector.status")}: {checklistLoading ? t("showroomInspector.checkingEllipsis") : checklist?.stale ? t("publishReadiness.needsValidation") : checklist?.valid ? t("showroomInspector.readyToPublish") : t("showroomInspector.blockingIssuesCount", { count: checklist?.errors?.length ?? 0 })}
            </PanelStatus>
          </span>
        </header>
        <PublishReadinessSummary checklist={checklist} loading={checklistLoading} onIssueSelect={onChecklistIssue} />
      </section>

      <button
        type="button"
        className="v2-inspector-advanced-toggle"
        aria-expanded={roomStructureOpen}
        onClick={() => setRoomStructureOpen((open) => !open)}
      >
        {roomStructureOpen ? t("showroomInspector.hideRoomStructure") : t("showroomInspector.showRoomStructure")}
      </button>

      <section className="v2-inspector-card" hidden={!roomStructureOpen}>
        <header>
          <span>
            <strong>{t("showroomInspector.space")}</strong>
            <PanelMeta label={t("showroomInspector.spaceType")} value={roomSummary} />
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
          <NumberField
            label={t("showroomInspector.workspaceRadius")}
            min={0.5}
            value={config.roomConfig?.workspaceRadius ?? 80}
            onChange={(workspaceRadius) => onRoom({ workspaceRadius })}
            hint={t("showroomInspector.workspaceRadiusHint")}
          />
        )}
      </section>

      <button
        type="button"
        className="v2-inspector-advanced-toggle"
        aria-expanded={draftHistoryOpen}
        onClick={() => setDraftHistoryOpen((open) => !open)}
      >
        {draftHistoryOpen ? t("showroomInspector.hideDraftHistory") : t("showroomInspector.showDraftHistory")}
      </button>

      <div hidden={!draftHistoryOpen}>
        <DraftRevisionHistory
          adminApiKey={adminApiKey}
          draftVersion={draftVersion}
          isDirty={isDirty}
          onRestore={onRestoreDraftRevision}
          showroomId={showroomId}
        />
      </div>
    </div>
  );
}
