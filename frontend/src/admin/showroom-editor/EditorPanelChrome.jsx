import { useRef } from "react";
import { getPanelResizeKeyboardDelta } from "../primitives/panelResize";

export function EditorPanelToggle({ side, collapsed, activity = false, onToggle, t }) {
  const panel = side === "left" ? t("shell.showroomAssetsAndScene") : t("shell.showroomInspector");
  const actionLabel = collapsed ? t("shell.expandPanel", { panel }) : t("shell.collapsePanel", { panel });
  const accessibleLabel = collapsed && activity ? `${actionLabel}. ${t("shell.panelHasUpdates")}` : actionLabel;
  return (
    <button type="button" className="v2-panel-toggle" aria-label={accessibleLabel} aria-expanded={!collapsed} title={actionLabel} onClick={onToggle}>
      {side === "left" ? (collapsed ? "\u203a" : "\u2039") : (collapsed ? "\u2039" : "\u203a")}
    </button>
  );
}

export function EditorPanelResizeHandle({ side, value, disabled = false, onResize, t }) {
  const startX = useRef(null);
  const onPointerDown = (event) => {
    startX.current = event.clientX;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event) => {
    if (startX.current == null) return;
    const delta = event.clientX - startX.current;
    if (Math.abs(delta) < 6) return;
    onResize(side === "left" ? delta : -delta);
    startX.current = event.clientX;
  };
  const stop = () => { startX.current = null; };
  if (disabled) return null;
  return (
    <div
      className={`v2-panel-resize-handle v2-panel-resize-handle--${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-valuemin={220}
      aria-valuemax={480}
      aria-valuenow={value}
      aria-label={t("shell.resizePanel", { panel: side === "left" ? t("shell.showroomAssetsAndScene") : t("shell.showroomInspector") })}
      tabIndex={0}
      onKeyDown={(event) => {
        const delta = getPanelResizeKeyboardDelta({ side, key: event.key, step: 20 });
        if (delta == null) return;
        event.preventDefault();
        onResize(delta);
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
    />
  );
}
