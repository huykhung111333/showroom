import { memo } from "react";
import { useTranslation } from "react-i18next";
import { Box, Camera, ChevronDown, Eye, Grid3X3, HelpCircle, Maximize2, Minimize2, MousePointer2, Move, Plus, Redo2, RefreshCw, RotateCcw, Ruler, Scale, Undo2 } from "lucide-react";
import { CANVAS_TOOLS, TRANSFORM_TOOL_MODES } from "../../showroom-v2/editorInteraction";

/**
 * X3 (MAINT-001): the editor canvas's floating DOM-overlay toolbar and
 * small overlay widgets (shortcuts popover, asset-loading progress, view
 * gizmo, empty-canvas guidance), extracted verbatim out of
 * ShowroomEditorPage.jsx — no behavior change, just moved. See
 * tasks/plan.md Phase 6 for the full X3 sequencing notes.
 */
const CANVAS_TOOL_BUTTONS = [
  { tool: CANVAS_TOOLS.SELECT, Icon: MousePointer2, titleKey: "canvasToolbar.selectTool" },
  { tool: CANVAS_TOOLS.MOVE, Icon: Move, titleKey: "canvasToolbar.moveTool", requiresSelection: true },
  { tool: CANVAS_TOOLS.ROTATE, Icon: RotateCcw, titleKey: "canvasToolbar.rotateTool", requiresSelection: true },
  { tool: CANVAS_TOOLS.SCALE, Icon: Scale, titleKey: "canvasToolbar.scaleTool", requiresSelection: true },
  { tool: CANVAS_TOOLS.CAMERA, Icon: Camera, titleKey: "canvasToolbar.cameraTool" },
];

export const FloatingCanvasToolbar = memo(function FloatingCanvasToolbar({
  activeTool,
  canFocusSelected,
  canRedo,
  canUndo,
  canUseSelectionTools,
  display,
  isolateSelected,
  isFullscreen,
  shortcutsOpen,
  transformMode,
  onCycleViewMode,
  onFocusSelected,
  onFullscreen,
  onIsolateSelected,
  onRedo,
  onResetView,
  onSetTool,
  onToggleShortcuts,
  onToggleBounds,
  onToggleGrid,
  onToggleHelpers,
  onUndo,
}) {
  const { t } = useTranslation("showroomEditor");
  return (
    <div className="v2-floating-toolbar" role="toolbar" aria-label={t("canvasToolbar.canvasTools")}>
      <button type="button" className="v2-floating-tool v2-floating-tool--command" disabled={!canUndo} onClick={onUndo} title={t("canvasToolbar.undo")} aria-label={t("canvasToolbar.undo")}>
        <Undo2 size={15} aria-hidden="true" />
      </button>
      <button type="button" className="v2-floating-tool v2-floating-tool--command" disabled={!canRedo} onClick={onRedo} title={t("canvasToolbar.redo")} aria-label={t("canvasToolbar.redo")}>
        <Redo2 size={15} aria-hidden="true" />
      </button>
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      {CANVAS_TOOL_BUTTONS.map(({ tool, Icon, titleKey, requiresSelection }) => {
        const title = t(titleKey);
        return (
          <button
            key={tool}
            type="button"
            className={`v2-floating-tool v2-floating-tool--tool${activeTool === tool ? " is-active" : ""}`}
            disabled={requiresSelection && !canUseSelectionTools}
            onClick={() => onSetTool(tool)}
            title={title}
            aria-label={title}
            aria-pressed={activeTool === tool || Boolean(TRANSFORM_TOOL_MODES[tool] && transformMode === TRANSFORM_TOOL_MODES[tool])}
          >
            <Icon size={15} aria-hidden="true" />
          </button>
        );
      })}
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--view-mode"
        onClick={onCycleViewMode}
        title={t("canvasToolbar.cycleViewportTitle")}
        aria-label={t("canvasToolbar.viewportModeLabel", { mode: display.mode })}
      >
        <span>{display.mode}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.grid ? " is-active" : ""}`}
        onClick={onToggleGrid}
        title={t("canvasToolbar.toggleGridTitle")}
        aria-label={t("canvasToolbar.toggleGrid")}
      >
        <Grid3X3 size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.bounds ? " is-active" : ""}`}
        onClick={onToggleBounds}
        title={t("canvasToolbar.toggleBoundsTitle")}
        aria-label={t("canvasToolbar.toggleBounds")}
      >
        <Ruler size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${display.helpers ? " is-active" : ""}`}
        onClick={onToggleHelpers}
        title={t("canvasToolbar.toggleHelpersTitle")}
        aria-label={t("canvasToolbar.toggleHelpers")}
      >
        <MousePointer2 size={15} aria-hidden="true" />
      </button>
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--command"
        onClick={onResetView}
        title={t("canvasToolbar.resetView")}
        aria-label={t("canvasToolbar.resetView")}
      >
        <RefreshCw size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--command"
        disabled={!canFocusSelected}
        onClick={onFocusSelected}
        title={t("canvasToolbar.focusSelected")}
        aria-label={t("canvasToolbar.focusSelected")}
      >
        <Box size={15} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--toggle${isolateSelected ? " is-active" : ""}`}
        disabled={!canUseSelectionTools}
        onClick={onIsolateSelected}
        title={t("canvasToolbar.isolateSelectedTitle")}
        aria-label={t("canvasToolbar.isolateSelected")}
      >
        <Eye size={15} aria-hidden="true" />
      </button>
      <span className="v2-floating-toolbar-sep" aria-hidden="true" />
      <button
        type="button"
        className="v2-floating-tool v2-floating-tool--command"
        onClick={onFullscreen}
        title={isFullscreen ? t("canvasToolbar.exitFullscreen") : t("canvasToolbar.fullscreen")}
        aria-label={isFullscreen ? t("canvasToolbar.exitFullscreen") : t("canvasToolbar.fullscreen")}
      >
        {isFullscreen ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
      </button>
      <button
        type="button"
        className={`v2-floating-tool v2-floating-tool--command${shortcutsOpen ? " is-active" : ""}`}
        onClick={onToggleShortcuts}
        title={t("canvasToolbar.keyboardShortcuts")}
        aria-label={t("canvasToolbar.keyboardShortcuts")}
        aria-expanded={shortcutsOpen}
      >
        <HelpCircle size={15} aria-hidden="true" />
      </button>
      {shortcutsOpen && <CanvasShortcutsPopover />}
    </div>
  );
});

function CanvasShortcutsPopover() {
  const { t } = useTranslation("showroomEditor");
  return (
    <div className="v2-canvas-shortcuts" role="dialog" aria-label={t("canvasToolbar.canvasShortcuts")}>
      <strong>{t("canvasToolbar.canvasControls")}</strong>
      <dl>
        <div><dt>{t("canvasToolbar.shortcutClick")}</dt><dd>{t("canvasToolbar.shortcutSelectProduct")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutSpaceDrag")}</dt><dd>{t("canvasToolbar.shortcutPanCamera")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutAltDrag")}</dt><dd>{t("canvasToolbar.shortcutOrbitCamera")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutMiddleDrag")}</dt><dd>{t("canvasToolbar.shortcutPanCamera")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutScroll")}</dt><dd>{t("canvasToolbar.shortcutZoom")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutF")}</dt><dd>{t("canvasToolbar.focusSelected")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutVWER")}</dt><dd>{t("canvasToolbar.shortcutVWERAction")}</dd></div>
        <div><dt>{t("canvasToolbar.shortcutCEsc")}</dt><dd>{t("canvasToolbar.shortcutCEscAction")}</dd></div>
      </dl>
    </div>
  );
}

export function CanvasAssetLoadingOverlay({ errors, loaded, percent, total }) {
  const { t } = useTranslation("showroomEditor");
  const pct = Math.max(0, Math.min(100, percent));
  const totalCount = total || 0;

  let phase = t("canvasToolbar.initialisingScene");
  if (totalCount > 0 && pct === 0) phase = t("canvasToolbar.preparingAssets");
  else if (pct > 0 && pct < 100) phase = t("canvasToolbar.loading3dModels");
  else if (pct >= 100) phase = t("canvasToolbar.finalising");

  return (
    <div className="v2-canvas-asset-loading" role="status" aria-label={t("canvasToolbar.loading3dAssets")}>
      <div className="v2-cal-spinner" aria-hidden="true" />
      <div className="v2-cal-text">
        <strong>{phase}</strong>
        {totalCount > 0 && (
          <span>{t("canvasToolbar.percentReady", { pct, loaded, total: totalCount })}</span>
        )}
      </div>
      <progress
        className="v2-cal-progress"
        max="100"
        value={pct}
        aria-valuenow={pct}
        aria-valuemin="0"
        aria-valuemax="100"
      />
      {errors?.length > 0 && (
        <small className="v2-cal-error">⚠️ {t("canvasToolbar.assetsFailedToLoad", { count: errors.length })}</small>
      )}
    </div>
  );
}

export const ViewGizmo = memo(function ViewGizmo({ onReset, onView }) {
  const { t } = useTranslation("showroomEditor");
  return (
    <div className="v2-view-gizmo" aria-label={t("canvasToolbar.viewOrientationControls")}>
      <button type="button" className="v2-view-gizmo-axis v2-view-gizmo-axis--y" onClick={() => onView("top")} aria-label={t("canvasToolbar.topView")}>Y</button>
      <div>
        <button type="button" className="v2-view-gizmo-axis v2-view-gizmo-axis--x" onClick={() => onView("right")} aria-label={t("canvasToolbar.rightView")}>X</button>
        <button type="button" className="v2-view-gizmo-home" onClick={onReset} aria-label={t("canvasToolbar.resetView")}>•</button>
        <button type="button" className="v2-view-gizmo-axis v2-view-gizmo-axis--z" onClick={() => onView("front")} aria-label={t("canvasToolbar.frontView")}>Z</button>
      </div>
    </div>
  );
});

export const CanvasGuidance = memo(function CanvasGuidance({ empty, onBrowseAssets }) {
  const { t } = useTranslation("showroomEditor");
  if (empty) {
    return (
      <div className="v2-canvas-empty">
        <div className="v2-canvas-empty-icon"><Box size={22} /></div>
        <strong>{t("canvasToolbar.startBuildingShowroom")}</strong>
        <span>{t("canvasToolbar.addModelFromLibraryHint")}</span>
        <button type="button" className="v2-toolbar-btn v2-toolbar-btn--primary" onClick={onBrowseAssets}>
          <Plus size={14} /> {t("canvasToolbar.browseAssets")}
        </button>
      </div>
    );
  }
  return (
    <div className="v2-canvas-hint" aria-hidden="true">
      {t("canvasToolbar.dragToOrbit")} <span /> {t("canvasToolbar.scrollToZoom")} <span /> {t("canvasToolbar.clickObjectToSelect")}
    </div>
  );
});
