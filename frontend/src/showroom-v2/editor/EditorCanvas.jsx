import { Canvas } from "@react-three/fiber";
import { GizmoHelper, GizmoViewport, Grid, OrbitControls, TransformControls } from "@react-three/drei";
import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { ShowroomV2Scene } from "../ShowroomV2Scene";
import { getInfiniteStudioConfig, getRoomDimensions } from "../roomGeometry";

// ─── Scene-level controls (must be inside Canvas) ────────────────────────────

function SceneControls({ selectedPlacementId, gizmoMode, snapEnabled, snapSize, onTransformChange }) {
  const { scene } = useThree();
  const orbitRef = useRef();
  const [target, setTarget] = useState(null);

  // Sync the THREE.Object3D for the selected placement (one-frame delay is acceptable).
  // Cleanup always resets target to null, so we don't need a synchronous setState
  // at the top of the effect body when selectedPlacementId is absent.
  useEffect(() => {
    if (!selectedPlacementId) return;
    let rafId;
    const find = () => {
      const obj = scene.getObjectByName(`placement-${selectedPlacementId}`);
      if (obj) { setTarget(obj); }
      else { rafId = requestAnimationFrame(find); }
    };
    find();
    return () => { cancelAnimationFrame(rafId); setTarget(null); };
  }, [scene, selectedPlacementId]);

  return (
    <>
      <OrbitControls
        ref={orbitRef}
        makeDefault
        enableDamping={false}
        mouseButtons={{ LEFT: 2, MIDDLE: 1, RIGHT: 0 }}
      />
      {target && (
        <TransformControls
          object={target}
          mode={gizmoMode}
          translationSnap={snapEnabled ? snapSize : null}
          rotationSnap={snapEnabled ? Math.PI / 12 : null}
          scaleSnap={snapEnabled ? 0.1 : null}
          onMouseDown={() => {
            if (orbitRef.current) orbitRef.current.enabled = false;
          }}
          onMouseUp={() => {
            if (orbitRef.current) orbitRef.current.enabled = true;
            // Flush final transform to store after drag ends
            if (target) {
              onTransformChange(selectedPlacementId, {
                position: target.position.toArray(),
                rotation: [target.rotation.x, target.rotation.y, target.rotation.z],
                scale: target.scale.toArray(),
              });
            }
          }}
        />
      )}
    </>
  );
}

// ─── Editor helpers (Grid + room boundary, editor-only) ──────────────────────

function EditorHelpers({ roomConfig, spaceType }) {
  const isStudio = spaceType === "INFINITE_STUDIO";
  const gridSize = isStudio
    ? getInfiniteStudioConfig(roomConfig).workspaceRadius * 2
    : (() => { const dims = getRoomDimensions(roomConfig ?? {}); return Math.max(dims.width, dims.depth); })();

  return (
    <>
      {/* Floor grid */}
      <Grid
        position={[0, 0.001, 0]}
        args={[gridSize + 4, gridSize + 4]}
        cellSize={1}
        cellThickness={0.5}
        cellColor="#334155"
        sectionSize={5}
        sectionThickness={1}
        sectionColor="#475569"
        fadeDistance={60}
        fadeStrength={1}
        followCamera={false}
        infiniteGrid={false}
      />
    </>
  );
}

// ─── Toolbar (DOM overlay) ────────────────────────────────────────────────────

function EditorToolbar({
  showroomName,
  status,
  gizmoMode,
  snapEnabled,
  snapSize,
  isDirty,
  saving,
  previewLink,
  onGizmoMode,
  onToggleSnap,
  onSnapSize,
  onSave,
  onPublish,
  onPreview,
  onBack,
}) {
  return (
    <div className="v2-toolbar">
      <div className="v2-toolbar-left">
        <button type="button" className="v2-toolbar-btn" onClick={onBack}>
          ← Back
        </button>
        <span className="v2-toolbar-title">
          {showroomName}
          {status && (
            <span className={`admin-status admin-status-${status.toLowerCase()}`} style={{ marginLeft: 6 }}>
              {status}
            </span>
          )}
        </span>
      </div>

      <div className="v2-toolbar-center">
        {[
          { mode: "translate", label: "Move (T)" },
          { mode: "rotate", label: "Rotate (R)" },
          { mode: "scale", label: "Scale (S)" },
        ].map(({ mode, label }) => (
          <button
            key={mode}
            type="button"
            title={label}
            className={`v2-toolbar-btn${gizmoMode === mode ? " v2-toolbar-btn--active" : ""}`}
            onClick={() => onGizmoMode(mode)}
          >
            {mode[0].toUpperCase()}
          </button>
        ))}

        <span className="v2-toolbar-divider" />

        <label className="v2-snap-toggle" title="Snap to grid">
          <input type="checkbox" checked={snapEnabled} onChange={(e) => onToggleSnap(e.target.checked)} />
          <span>Snap</span>
        </label>
        {snapEnabled && (
          <input
            type="number"
            className="v2-snap-input"
            value={snapSize}
            min={0.05}
            step={0.05}
            onChange={(e) => onSnapSize(parseFloat(e.target.value) || 0.25)}
            title="Snap size (units)"
          />
        )}
      </div>

      <div className="v2-toolbar-right">
        {previewLink && (
          <button
            type="button"
            className="v2-toolbar-btn"
            title="Copy preview link for draft"
            onClick={() => { navigator.clipboard.writeText(previewLink).catch(() => {}); }}
          >
            Copy Preview Link
          </button>
        )}
        <button
          type="button"
          className="v2-toolbar-btn"
          onClick={onPreview}
          title="Preview as visitor"
        >
          Preview
        </button>
        <button
          type="button"
          className={`v2-toolbar-btn${isDirty ? " v2-toolbar-btn--primary" : ""}`}
          disabled={!isDirty || saving}
          onClick={onSave}
        >
          {saving ? "Saving…" : "Save"}
        </button>
        {status === "DRAFT" && (
          <button
            type="button"
            className="v2-toolbar-btn v2-toolbar-btn--publish"
            disabled={saving}
            onClick={onPublish}
          >
            Publish
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Main exported component ─────────────────────────────────────────────────

export function EditorCanvas({
  showroom,
  placements,
  selectedPlacementId,
  gizmoMode,
  snapEnabled,
  snapSize,
  isDirty,
  saving,
  previewLink,
  isPreviewMode,
  onPlacementClick,
  onTransformChange,
  onGizmoMode,
  onToggleSnap,
  onSnapSize,
  onSave,
  onPublish,
  onPreview,
  onBack,
}) {
  const spaceType = showroom?.spaceType ?? "BOUNDED_ROOM";
  const initialCameraPos = spaceType === "INFINITE_STUDIO" ? [0, 3, 8] : [0, 8, 9];
  const showOnboarding = !isPreviewMode && placements.length === 0;
  // Keyboard shortcuts for gizmo mode (only in edit mode)
  useEffect(() => {
    if (isPreviewMode) return;
    function onKey(e) {
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;
      if (e.key === "t" || e.key === "T") onGizmoMode("translate");
      if (e.key === "r" || e.key === "R") onGizmoMode("rotate");
      if (e.key === "s" || e.key === "S") onGizmoMode("scale");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onGizmoMode, isPreviewMode]);

  return (
    <div className="v2-canvas-wrapper">
      <EditorToolbar
        showroomName={showroom?.name ?? ""}
        status={showroom?.status}
        gizmoMode={gizmoMode}
        snapEnabled={snapEnabled}
        snapSize={snapSize}
        isDirty={isDirty}
        saving={saving}
        previewLink={previewLink}
        onGizmoMode={onGizmoMode}
        onToggleSnap={onToggleSnap}
        onSnapSize={onSnapSize}
        onSave={onSave}
        onPublish={onPublish}
        onPreview={onPreview}
        onBack={onBack}
      />

      <Canvas
        shadows
        gl={{ antialias: true, preserveDrawingBuffer: true }}
        camera={{ position: initialCameraPos, fov: isPreviewMode ? 75 : 50 }}
        style={{ flex: 1 }}
      >
        <ShowroomV2Scene
          showroom={showroom}
          placements={placements}
          mode={isPreviewMode ? "preview" : "editor"}
          selectedPlacementId={isPreviewMode ? null : selectedPlacementId}
          onPlacementClick={isPreviewMode ? undefined : onPlacementClick}
        >
          {!isPreviewMode && (
            <>
              <SceneControls
                selectedPlacementId={selectedPlacementId}
                gizmoMode={gizmoMode}
                snapEnabled={snapEnabled}
                snapSize={snapSize}
                onTransformChange={onTransformChange}
              />
              <EditorHelpers roomConfig={showroom?.roomConfig} spaceType={spaceType} />
            </>
          )}
        </ShowroomV2Scene>

        {!isPreviewMode && (
          <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
            <GizmoViewport axisColors={["#ef4444", "#22c55e", "#3b82f6"]} labelColor="white" />
          </GizmoHelper>
        )}
      </Canvas>

      {/* Empty-room onboarding */}
      {showOnboarding && (
        <div className="v2-onboarding">
          <div className="v2-onboarding-card">
            <div className="v2-onboarding-title">Room is empty</div>
            <div className="v2-onboarding-hint">
              Add a product from the left panel.<br />
              Right drag to orbit · Middle drag to pan · Wheel to zoom.
            </div>
          </div>
        </div>
      )}

      {/* Preview mode banner */}
      {isPreviewMode && (
        <div className="v2-preview-banner">
          <span>Preview Mode — this is how visitors will see the space</span>
          <button type="button" className="v2-toolbar-btn" onClick={onPreview}>
            Back to Edit
          </button>
        </div>
      )}
    </div>
  );
}
