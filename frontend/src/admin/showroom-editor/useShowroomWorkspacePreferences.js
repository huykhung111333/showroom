import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_EDITOR_LAYOUT, EDITOR_LAYOUT_STORAGE_KEY, normalizeEditorLayout } from "./editorLayoutState";
import { normalizeTransformSnap } from "./transformSnap";

const TRANSFORM_SNAP_STORAGE_KEY = "showroom-editor-transform-snap";

function loadTransformSnapPreference() {
  try {
    return normalizeTransformSnap(JSON.parse(window.localStorage.getItem(TRANSFORM_SNAP_STORAGE_KEY) ?? "null"));
  } catch {
    return normalizeTransformSnap(null);
  }
}

function loadEditorLayoutPreference() {
  try {
    return normalizeEditorLayout(JSON.parse(window.localStorage.getItem(EDITOR_LAYOUT_STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_EDITOR_LAYOUT;
  }
}

/** Owns non-persisted workspace layout and transform authoring preferences. */
export function useShowroomWorkspacePreferences({
  assetCount,
  config,
  galleryCount,
  leftPanelTab,
  placementCount,
  selectedLightId,
  selectedLightKind,
  selectedPlacementId,
  selectedWaypointId,
}) {
  const [editorLayout, setEditorLayout] = useState(loadEditorLayoutPreference);
  const [panelActivity, setPanelActivity] = useState({ left: false, right: false });
  const [transformSnap, setTransformSnap] = useState(loadTransformSnapPreference);
  const [transformSnapBypassed, setTransformSnapBypassed] = useState(false);
  const editorLayoutRef = useRef(editorLayout);
  const panelActivityTimersRef = useRef({ left: null, right: null });
  const panelActivityInitializedRef = useRef({ left: false, right: false });

  const signalPanelActivity = useCallback((side) => {
    const collapsed = side === "left" ? editorLayoutRef.current.leftCollapsed : editorLayoutRef.current.rightCollapsed;
    if (!collapsed) return;
    const existingTimer = panelActivityTimersRef.current[side];
    if (existingTimer) window.clearTimeout(existingTimer);
    setPanelActivity((current) => ({ ...current, [side]: true }));
    panelActivityTimersRef.current[side] = window.setTimeout(() => {
      setPanelActivity((current) => ({ ...current, [side]: false }));
      panelActivityTimersRef.current[side] = null;
    }, 1800);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(TRANSFORM_SNAP_STORAGE_KEY, JSON.stringify(transformSnap));
    } catch {
      // A blocked storage preference must not prevent authoring.
    }
  }, [transformSnap]);

  useEffect(() => {
    try {
      window.localStorage.setItem(EDITOR_LAYOUT_STORAGE_KEY, JSON.stringify(editorLayout));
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
  }, [assetCount, galleryCount, leftPanelTab, placementCount, selectedPlacementId, signalPanelActivity]);

  useEffect(() => {
    if (!panelActivityInitializedRef.current.right) {
      panelActivityInitializedRef.current.right = true;
      return;
    }
    signalPanelActivity("right");
  }, [config, leftPanelTab, selectedLightId, selectedLightKind, selectedPlacementId, selectedWaypointId, signalPanelActivity]);

  useEffect(() => () => {
    Object.values(panelActivityTimersRef.current).forEach((timer) => {
      if (timer) window.clearTimeout(timer);
    });
  }, []);

  useEffect(() => {
    const updateBypass = (event) => setTransformSnapBypassed(Boolean(event.shiftKey));
    const clearBypass = () => setTransformSnapBypassed(false);
    window.addEventListener("keydown", updateBypass);
    window.addEventListener("keyup", updateBypass);
    window.addEventListener("blur", clearBypass);
    return () => {
      window.removeEventListener("keydown", updateBypass);
      window.removeEventListener("keyup", updateBypass);
      window.removeEventListener("blur", clearBypass);
    };
  }, []);

  return {
    editorLayout,
    panelActivity,
    setEditorLayout,
    setTransformSnap,
    transformSnap,
    transformSnapBypassed,
  };
}
