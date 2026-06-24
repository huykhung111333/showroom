import { useProductEditorStore } from "../../stores/useProductEditorStore";

const ACTION_TYPES = [
  { value: "show_panel", label: "Show info panel" },
  { value: "show_callout", label: "Show callout" },
  { value: "open_url", label: "Open URL" },
  { value: "play_tour_step", label: "Play tour step" },
  { value: "toggle_variant", label: "Toggle variant" },
  { value: "none", label: "Focus only" },
];

const TRANSITIONS = [
  { value: "smooth_orbit", label: "Smooth orbit" },
  { value: "dolly_in", label: "Dolly in" },
  { value: "fly_in", label: "Fly in" },
  { value: "cut", label: "Cut" },
];

export function HotspotForm({ localId }) {
  const hotspot = useProductEditorStore((s) =>
    s.draftConfig.hotspots?.find((h) => h.localId === localId),
  );
  const colors = useProductEditorStore((s) => s.draftConfig.colors ?? []);
  const materials = useProductEditorStore((s) => s.draftConfig.materials ?? []);
  const tourSteps = useProductEditorStore((s) => s.draftConfig.tour?.steps ?? []);
  const currentCameraState = useProductEditorStore((s) => s.currentCameraState);
  const previewRequest = useProductEditorStore((s) => s.hotspotPreviewRequest);
  const updateHotspot = useProductEditorStore((s) => s.updateHotspot);
  const previewHotspot = useProductEditorStore((s) => s.previewHotspot);

  if (!hotspot) return null;

  const marker = normalizeMarker(hotspot);
  const focus = normalizeFocus(hotspot);
  const action = normalizeAction(hotspot);
  const showActionPreview = previewRequest?.localId === localId && previewRequest.mode === "full";

  function field(key) {
    return (value) => updateHotspot(localId, { [key]: value });
  }

  function updateFocus(patch) {
    const next = { ...focus, ...patch };
    updateHotspot(localId, {
      focus: next,
      cameraPosition: next.cameraPosition,
      target: next.target,
    });
  }

  function updateAction(patch) {
    const next = { ...action, ...patch };
    updateHotspot(localId, {
      action: next,
      actionType: next.type,
    });
  }

  function setFocusFromCurrentCamera() {
    if (!currentCameraState?.position) return;
    updateFocus({
      enabled: true,
      cameraPosition: currentCameraState.position,
      target: currentCameraState.target ?? marker.position,
    });
  }

  return (
    <div className="pe-hotspot-form">
      <div className="pe-hotspot-form-header">
        <span className="pe-panel-title">Edit Hotspot</span>
      </div>

      <section className="pe-hotspot-section">
        <h4>Content</h4>
        <label className="pe-label">
          <span>Title</span>
          <input value={hotspot.title ?? ""} onChange={(e) => field("title")(e.target.value)} placeholder="Hotspot title" maxLength={200} />
        </label>
        <label className="pe-label">
          <span>Description</span>
          <textarea rows={3} value={hotspot.description ?? ""} onChange={(e) => field("description")(e.target.value)} placeholder="What should the user see?" maxLength={2000} />
        </label>
      </section>

      <section className="pe-hotspot-section">
        <h4>When clicked</h4>
        <label className="pe-label">
          <span>Action</span>
          <select value={action.type} onChange={(e) => updateAction({ type: e.target.value })}>
            {ACTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>

        {(action.type === "show_panel" || action.type === "show_callout") && (
          <>
            <label className="pe-label">
              <span>Action title</span>
              <input value={action.title ?? ""} onChange={(e) => updateAction({ title: e.target.value })} placeholder="Uses hotspot title if empty" />
            </label>
            <label className="pe-label">
              <span>Action body</span>
              <textarea rows={3} value={action.body ?? ""} onChange={(e) => updateAction({ body: e.target.value })} placeholder="Uses description if empty" />
            </label>
          </>
        )}

        {action.type === "open_url" && (
          <label className="pe-label">
            <span>URL</span>
            <input type="url" value={action.url ?? ""} onChange={(e) => updateAction({ url: e.target.value })} placeholder="https://example.com" />
          </label>
        )}

        {action.type === "play_tour_step" && (
          <label className="pe-label">
            <span>Tour step</span>
            <select value={action.tourStepId ?? ""} onChange={(e) => updateAction({ tourStepId: e.target.value || null })}>
              <option value="">Select tour step</option>
              {tourSteps.map((step) => <option key={step.localId} value={step.localId}>{step.title || step.localId}</option>)}
            </select>
          </label>
        )}

        {action.type === "toggle_variant" && (
          <>
            <label className="pe-label">
              <span>Color</span>
              <select value={action.variantColorId ?? ""} onChange={(e) => updateAction({ variantColorId: e.target.value || null })}>
                <option value="">No color change</option>
                {colors.map((color) => <option key={color.id} value={color.id}>{color.label}</option>)}
              </select>
            </label>
            <label className="pe-label">
              <span>Material</span>
              <select value={action.variantMaterialId ?? ""} onChange={(e) => updateAction({ variantMaterialId: e.target.value || null })}>
                <option value="">No material change</option>
                {materials.map((mat) => <option key={mat.id} value={mat.id}>{mat.label}</option>)}
              </select>
            </label>
          </>
        )}

        <button type="button" className="pe-btn pe-btn--secondary" style={{ width: "100%" }} onClick={() => previewHotspot(localId, "full")}>
          Preview interaction
        </button>
        {showActionPreview && <ActionPreview hotspot={hotspot} action={action} />}
      </section>

      <section className="pe-hotspot-section">
        <h4>Focus Camera</h4>
        <label className="pe-label pe-label--inline">
          <input type="checkbox" checked={focus.enabled !== false} onChange={(e) => updateFocus({ enabled: e.target.checked })} />
          <span>Focus camera first</span>
        </label>
        <label className="pe-label">
          <span>Transition</span>
          <select value={focus.transitionPreset} onChange={(e) => updateFocus({ transitionPreset: e.target.value })}>
            {TRANSITIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>
        <label className="pe-range-field">
          <span>Duration<strong>{focus.durationMs}ms</strong></span>
          <input type="range" min="300" max="4000" step="100" value={focus.durationMs} onChange={(e) => updateFocus({ durationMs: Number(e.target.value) })} />
        </label>
        <div className="pe-hotspot-actions">
          <button type="button" className="pe-btn pe-btn--sm" onClick={setFocusFromCurrentCamera} disabled={!currentCameraState?.position}>
            Set from current camera
          </button>
          <button type="button" className="pe-btn pe-btn--sm" onClick={() => previewHotspot(localId, "focus")}>
            Preview focus
          </button>
        </div>
      </section>

      <details className="pe-hotspot-details">
        <summary>Placement details</summary>
        <div className="pe-pos-display">
          <span className="pe-muted pe-pos-label">{marker.anchorMode === "floor" ? "Floor position" : "Surface position"}</span>
          <code className="pe-pos-code">[{marker.position.map((v) => Number(v).toFixed(2)).join(", ")}]</code>
        </div>
        {marker.objectName && <p className="pe-muted">Object: {marker.objectName}</p>}
        {marker.materialName && <p className="pe-muted">Material: {marker.materialName}</p>}
      </details>
    </div>
  );
}

function ActionPreview({ action, hotspot }) {
  const title = action.title || hotspot.title || "Hotspot";
  const body = action.body || hotspot.description || "No content configured.";
  const fallbackNote = "Camera focus runs first when enabled.";

  return (
    <div className="pe-hotspot-action-preview" role="status">
      <strong>Interaction preview</strong>
      {action.type === "show_panel" && (
        <div className="pe-hotspot-action-preview-panel">
          <span>Info panel</span>
          <h5>{title}</h5>
          <p>{body}</p>
        </div>
      )}
      {action.type === "show_callout" && (
        <div className="pe-hotspot-action-preview-callout">
          <span>{title}</span>
          {body && <p>{body}</p>}
        </div>
      )}
      {action.type === "open_url" && (
        <p className="pe-hotspot-action-preview-note">
          Opens {action.url || "the configured URL"} after focus.
        </p>
      )}
      {action.type === "play_tour_step" && (
        <p className="pe-hotspot-action-preview-note">
          Continues to {action.tourStepId || "a selected tour step"} after focus.
        </p>
      )}
      {action.type === "toggle_variant" && (
        <p className="pe-hotspot-action-preview-note">
          Applies the selected color/material variant after focus.
        </p>
      )}
      {action.type === "none" && (
        <p className="pe-hotspot-action-preview-note">No extra action. Camera focus only.</p>
      )}
      <small>{fallbackNote}</small>
    </div>
  );
}

function normalizeMarker(hotspot) {
  const position = hotspot.marker?.position ?? hotspot.markerPosition ?? [0, 0, 0];
  return {
    position,
    normal: hotspot.marker?.normal ?? [0, 1, 0],
    anchorMode: hotspot.marker?.anchorMode ?? "surface",
    objectName: hotspot.marker?.objectName ?? null,
    materialName: hotspot.marker?.materialName ?? null,
  };
}

function normalizeFocus(hotspot) {
  return {
    enabled: hotspot.focus?.enabled ?? true,
    cameraPosition: hotspot.focus?.cameraPosition ?? hotspot.cameraPosition ?? [0, 1, 3],
    target: hotspot.focus?.target ?? hotspot.target ?? normalizeMarker(hotspot).position,
    transitionPreset: hotspot.focus?.transitionPreset ?? "smooth_orbit",
    durationMs: hotspot.focus?.durationMs ?? 1200,
    easingId: hotspot.focus?.easingId ?? "smooth",
  };
}

function normalizeAction(hotspot) {
  const legacyType = hotspot.actionType === "show_text" ? "show_panel" : hotspot.actionType;
  return {
    type: hotspot.action?.type ?? legacyType ?? "show_panel",
    title: hotspot.action?.title ?? "",
    body: hotspot.action?.body ?? "",
    url: hotspot.action?.url ?? hotspot.url ?? "",
    variantColorId: hotspot.action?.variantColorId ?? null,
    variantMaterialId: hotspot.action?.variantMaterialId ?? null,
    tourStepId: hotspot.action?.tourStepId ?? null,
  };
}
