import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { getPanelResizeKeyboardDelta } from "../primitives/panelResize";
import {
  clampProductEditorPanelWidth,
  DEFAULT_PRODUCT_EDITOR_LAYOUT,
  normalizeProductEditorLayout,
  PRODUCT_EDITOR_LAYOUT_STORAGE_KEY,
} from "./productEditorLayoutState";

const MIN_PANEL_WIDTH = 220;
const MAX_PANEL_WIDTH = 440;
const COLLAPSED_PANEL_WIDTH = 38;
const PANEL_ACTIVITY_DURATION_MS = 1800;

function loadProductEditorLayoutPreference() {
  if (typeof window === "undefined") return DEFAULT_PRODUCT_EDITOR_LAYOUT;
  try {
    return normalizeProductEditorLayout(JSON.parse(window.localStorage.getItem(PRODUCT_EDITOR_LAYOUT_STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_PRODUCT_EDITOR_LAYOUT;
  }
}

export function EditorLayout({ center, header, leftSidebar, preview = false, rightPanel }) {
  const { t } = useTranslation("editor");
  const canvasFocusMode = useProductEditorStore((state) => state.canvasFocusMode);
  const editorMode = useProductEditorStore((state) => state.editorMode);
  const inspectorTab = useProductEditorStore((state) => state.inspectorTab);
  const [editorLayout, setEditorLayout] = useState(loadProductEditorLayoutPreference);
  const [panelActivity, setPanelActivity] = useState({ left: false, right: false });
  const editorLayoutRef = useRef(editorLayout);
  const panelActivityTimersRef = useRef({ left: null, right: null });
  const panelActivityInitializedRef = useRef({ left: false, right: false });
  const { leftCollapsed, leftWidth, rightCollapsed, rightWidth } = editorLayout;
  const hideLeft = canvasFocusMode;
  const hideRight = preview || canvasFocusMode;
  const bodyStyle = {
    "--pe-left-width": hideLeft ? "0px" : `${leftCollapsed ? COLLAPSED_PANEL_WIDTH : leftWidth}px`,
    "--pe-right-width": hideRight ? "0px" : `${rightCollapsed ? COLLAPSED_PANEL_WIDTH : rightWidth}px`,
  };

  // Holds the active drag's cleanup function so it can be torn down if the
  // component unmounts mid-drag (e.g. navigating away while still holding
  // the pointer down) instead of leaking window listeners until a pointerup
  // that may never come.
  const activeDragCleanupRef = useRef(null);

  const clearPanelActivity = useCallback((side) => {
    const existingTimer = panelActivityTimersRef.current[side];
    if (existingTimer) window.clearTimeout(existingTimer);
    panelActivityTimersRef.current[side] = null;
    setPanelActivity((current) => current[side] ? { ...current, [side]: false } : current);
  }, []);

  const signalPanelActivity = useCallback((side) => {
    const collapsed = side === "left" ? editorLayoutRef.current.leftCollapsed : editorLayoutRef.current.rightCollapsed;
    if (!collapsed) return;
    clearPanelActivity(side);
    setPanelActivity((current) => ({ ...current, [side]: true }));
    panelActivityTimersRef.current[side] = window.setTimeout(() => {
      setPanelActivity((current) => ({ ...current, [side]: false }));
      panelActivityTimersRef.current[side] = null;
    }, PANEL_ACTIVITY_DURATION_MS);
  }, [clearPanelActivity]);

  const updateEditorLayout = useCallback((updater) => {
    setEditorLayout((current) => {
      const next = typeof updater === "function" ? updater(current) : updater;
      editorLayoutRef.current = next;
      return next;
    });
  }, []);

  const resizePanel = useCallback((side, width) => {
    updateEditorLayout((current) => ({
      ...current,
      [side === "left" ? "leftWidth" : "rightWidth"]: clampProductEditorPanelWidth(width, side === "left" ? current.leftWidth : current.rightWidth),
    }));
  }, [updateEditorLayout]);

  const togglePanel = useCallback((side) => {
    const collapseKey = side === "left" ? "leftCollapsed" : "rightCollapsed";
    const willCollapse = !editorLayoutRef.current[collapseKey];
    updateEditorLayout((current) => ({ ...current, [collapseKey]: willCollapse }));
    if (!willCollapse) clearPanelActivity(side);
  }, [clearPanelActivity, updateEditorLayout]);

  const resizeFromPointer = useCallback((side, startEvent) => {
    startEvent.currentTarget.setPointerCapture?.(startEvent.pointerId);
    const startX = startEvent.clientX;
    const startWidth = side === "left" ? leftWidth : rightWidth;
    function move(event) {
      const delta = side === "left" ? event.clientX - startX : startX - event.clientX;
      resizePanel(side, startWidth + delta);
    }
    function stop() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      activeDragCleanupRef.current = null;
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
    activeDragCleanupRef.current = stop;
  }, [leftWidth, resizePanel, rightWidth]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PRODUCT_EDITOR_LAYOUT_STORAGE_KEY, JSON.stringify(editorLayout));
    } catch {
      // Layout preferences are non-critical.
    }
  }, [editorLayout]);

  useEffect(() => {
    editorLayoutRef.current = editorLayout;
  }, [editorLayout]);

  useEffect(() => {
    if (!panelActivityInitializedRef.current.left) {
      panelActivityInitializedRef.current.left = true;
      return;
    }
    signalPanelActivity("left");
  }, [editorMode, signalPanelActivity]);

  useEffect(() => {
    if (!panelActivityInitializedRef.current.right) {
      panelActivityInitializedRef.current.right = true;
      return;
    }
    signalPanelActivity("right");
  }, [inspectorTab, signalPanelActivity]);

  useEffect(() => {
    const activityTimers = panelActivityTimersRef.current;
    return () => {
      activeDragCleanupRef.current?.();
      Object.values(activityTimers).forEach((timer) => {
        if (timer) window.clearTimeout(timer);
      });
    };
  }, []);

  return (
    <div className="pe-shell">
      <div className="pe-header">{header}</div>
      <div className={`pe-body${preview ? " pe-body--preview" : ""}${canvasFocusMode ? " pe-body--focus" : ""}`} style={bodyStyle}>
        {!hideLeft && (
          <aside className={`pe-sidebar-left${leftCollapsed ? " is-collapsed" : ""}${panelActivity.left ? " has-activity" : ""}`}>
            <PanelToggle side="left" collapsed={leftCollapsed} activity={panelActivity.left} onToggle={() => togglePanel("left")} t={t} />
            {leftSidebar}
          </aside>
        )}
        {!hideLeft && !leftCollapsed && <ResizeHandle side="left" onPointerDown={resizeFromPointer} onResize={(width) => resizePanel("left", width)} value={leftWidth} label={t("layout.resizeLeft")} />}
        <main className="pe-center">{center}</main>
        {!hideRight && !rightCollapsed && <ResizeHandle side="right" onPointerDown={resizeFromPointer} onResize={(width) => resizePanel("right", width)} value={rightWidth} label={t("layout.resizeRight")} />}
        {!hideRight && (
          <aside className={`pe-sidebar-right${rightCollapsed ? " is-collapsed" : ""}${panelActivity.right ? " has-activity" : ""}`}>
            <PanelToggle side="right" collapsed={rightCollapsed} activity={panelActivity.right} onToggle={() => togglePanel("right")} t={t} />
            {rightPanel}
          </aside>
        )}
      </div>
    </div>
  );
}

function PanelToggle({ activity, collapsed, onToggle, side, t }) {
  const actionLabel = collapsed
    ? t(side === "left" ? "layout.showLeft" : "layout.showRight")
    : t(side === "left" ? "layout.hideLeft" : "layout.hideRight");
  const accessibleLabel = collapsed && activity ? `${actionLabel}. ${t("layout.panelHasUpdates")}` : actionLabel;
  return (
    <button type="button" className="pe-panel-toggle" aria-label={accessibleLabel} aria-expanded={!collapsed} title={actionLabel} onClick={onToggle}>
      {side === "left" ? (collapsed ? "›" : "‹") : (collapsed ? "‹" : "›")}
    </button>
  );
}

function ResizeHandle({ label, onPointerDown, onResize, side, value }) {
  function handleKeyDown(event) {
    const delta = getPanelResizeKeyboardDelta({ side, key: event.key, step: 16 });
    if (delta == null) return;
    event.preventDefault();
    onResize(value + delta);
  }

  return (
    <div
      className={`pe-panel-resizer pe-panel-resizer--${side}`}
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      aria-valuemin={MIN_PANEL_WIDTH}
      aria-valuemax={MAX_PANEL_WIDTH}
      aria-valuenow={value}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onPointerDown={(event) => onPointerDown(side, event)}
    />
  );
}
