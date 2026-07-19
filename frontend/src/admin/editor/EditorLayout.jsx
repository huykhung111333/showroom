import { useCallback, useEffect, useRef, useState } from "react";
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

const MIN_PANEL_WIDTH = 220;
const MAX_PANEL_WIDTH = 440;

export function EditorLayout({ center, header, leftSidebar, preview = false, rightPanel }) {
  const { t } = useTranslation("editor");
  const canvasFocusMode = useProductEditorStore((state) => state.canvasFocusMode);
  const [leftWidth, setLeftWidth] = useState(280);
  const [rightWidth, setRightWidth] = useState(280);
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const hideLeft = canvasFocusMode || leftCollapsed;
  const hideRight = preview || canvasFocusMode || rightCollapsed;
  const bodyStyle = {
    "--pe-left-width": hideLeft ? "0px" : `${leftWidth}px`,
    "--pe-right-width": hideRight ? "0px" : `${rightWidth}px`,
  };

  // Holds the active drag's cleanup function so it can be torn down if the
  // component unmounts mid-drag (e.g. navigating away while still holding
  // the pointer down) instead of leaking window listeners until a pointerup
  // that may never come.
  const activeDragCleanupRef = useRef(null);

  const resizeFromPointer = useCallback((side, startEvent) => {
    startEvent.currentTarget.setPointerCapture?.(startEvent.pointerId);
    const startX = startEvent.clientX;
    const startWidth = side === "left" ? leftWidth : rightWidth;
    function move(event) {
      const delta = side === "left" ? event.clientX - startX : startX - event.clientX;
      const next = clampPanelWidth(startWidth + delta);
      if (side === "left") setLeftWidth(next);
      else setRightWidth(next);
    }
    function stop() {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      activeDragCleanupRef.current = null;
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
    activeDragCleanupRef.current = stop;
  }, [leftWidth, rightWidth]);

  useEffect(() => {
    return () => activeDragCleanupRef.current?.();
  }, []);

  return (
    <div className="pe-shell">
      <div className="pe-header">{header}</div>
      <div className={`pe-body${preview ? " pe-body--preview" : ""}${canvasFocusMode ? " pe-body--focus" : ""}`} style={bodyStyle}>
        {!hideLeft && <aside className="pe-sidebar-left">{leftSidebar}</aside>}
        {!hideLeft && <ResizeHandle side="left" onPointerDown={resizeFromPointer} onResize={setLeftWidth} value={leftWidth} label={t("layout.resizeLeft")} />}
        <main className="pe-center">{center}</main>
        {!hideRight && <ResizeHandle side="right" onPointerDown={resizeFromPointer} onResize={setRightWidth} value={rightWidth} label={t("layout.resizeRight")} />}
        {!hideRight && <aside className="pe-sidebar-right">{rightPanel}</aside>}
        {!canvasFocusMode && (
          <div className="pe-panel-visibility-controls" aria-label={t("layout.panelControls")}>
            <button type="button" onClick={() => setLeftCollapsed((value) => !value)} aria-label={leftCollapsed ? t("layout.showLeft") : t("layout.hideLeft")}>
              {leftCollapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
            </button>
            {!preview && (
              <button type="button" onClick={() => setRightCollapsed((value) => !value)} aria-label={rightCollapsed ? t("layout.showRight") : t("layout.hideRight")}>
                {rightCollapsed ? <PanelRightOpen size={15} /> : <PanelRightClose size={15} />}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ResizeHandle({ label, onPointerDown, onResize, side, value }) {
  function handleKeyDown(event) {
    const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!direction) return;
    event.preventDefault();
    const sideDirection = side === "left" ? direction : -direction;
    onResize(clampPanelWidth(value + (sideDirection * 16)));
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

function clampPanelWidth(value) {
  return Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, value));
}
