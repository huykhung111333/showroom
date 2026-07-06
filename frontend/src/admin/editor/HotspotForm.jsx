import { useEffect } from "react";
import { Camera, Eye } from "lucide-react";
import { getAnchorLabel } from "../../canvas/hotspotAnchors";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorIconButton } from "./EditorIconButton";

const ACTION_TYPES = [
  { value: "show_panel", label: "Info panel" },
  { value: "show_callout", label: "Callout" },
  { value: "open_url", label: "Open URL" },
  { value: "play_tour_step", label: "Tour step" },
  { value: "toggle_variant", label: "Variant" },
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
    s.draftConfig.hotspots?.find((h) => (h.localId ?? h.id) === localId),
  );
  const colors = useProductEditorStore((s) => s.draftConfig.colors ?? []);
  const materials = useProductEditorStore((s) => s.draftConfig.materials ?? []);
  const tourSteps = useProductEditorStore((s) => s.draftConfig.tour?.steps ?? []);
  const currentCameraState = useProductEditorStore((s) => s.currentCameraState);
  const previewRequest = useProductEditorStore((s) => s.hotspotPreviewRequest);
  const anchorStatus = useProductEditorStore((s) => s.hotspotAnchorStatus?.[localId]);
  const updateHotspot = useProductEditorStore((s) => s.updateHotspot);
  const previewHotspot = useProductEditorStore((s) => s.previewHotspot);
  const setPreviewColor = useProductEditorStore((s) => s.setPreviewColor);
  const setPreviewMaterial = useProductEditorStore((s) => s.setPreviewMaterial);
  const selectTourStep = useProductEditorStore((s) => s.selectTourStep);

  const action = normalizeAction(hotspot ?? {});

  useEffect(() => {
    if (!hotspot) return;
    if (!action.title && !action.body) return;
    // Legacy action.title/body overrode hotspot.title/description when set (see
    // ProductViewerExperience.jsx's `action?.title || title` fallback). Fold that
    // effective value back into the hotspot fields before dropping the separate
    // override inputs, so existing hotspots keep showing the same content.
    updateHotspot(
      localId,
      {
        title: action.title || hotspot.title,
        description: action.body || hotspot.description,
        action: { ...action, title: "", body: "" },
      },
      { undo: false, silent: true },
    );
  }, [action, hotspot, localId, updateHotspot]);

  if (!hotspot) return null;

  const marker = normalizeMarker(hotspot);
  const focus = normalizeFocus(hotspot);
  const showActionPreview = previewRequest?.localId === localId && previewRequest.mode === "full";
  const actionErrors = validateAction(action, { colors, materials, tourSteps });

  function updateTitle(value) {
    updateHotspot(localId, {
      title: value,
      action: { ...action, title: "" },
    });
  }

  function updateDescription(value) {
    updateHotspot(localId, {
      description: value,
      action: { ...action, body: "" },
    });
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
    const next = { ...action, ...patch, title: "", body: "" };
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

  function previewInteraction() {
    previewHotspot(localId, "full");
    if (action.type === "toggle_variant") {
      if (action.variantColorId) setPreviewColor(action.variantColorId);
      if (action.variantMaterialId) setPreviewMaterial(action.variantMaterialId);
    }
    if (action.type === "play_tour_step" && action.tourStepId) {
      selectTourStep(action.tourStepId);
    }
  }

  return (
    <div className="pe-hotspot-editor">
      <HotspotGroup title="Content">
        <HotspotRow label="Title">
          <input value={hotspot.title ?? ""} onChange={(e) => updateTitle(e.target.value)} placeholder="Hotspot title" maxLength={200} />
        </HotspotRow>
        {(action.type === "show_panel" || action.type === "show_callout") && (
          <HotspotTextArea label="Description" value={hotspot.description ?? ""} onChange={updateDescription} placeholder="What should the user see?" />
        )}
      </HotspotGroup>

      <HotspotGroup
        title="Action"
        action={
          <EditorIconButton aria-label="Preview hotspot interaction" tooltip="Preview hotspot interaction" onClick={previewInteraction}>
            <Eye size={14} strokeWidth={2} />
          </EditorIconButton>
        }
      >
        <HotspotRow label="Action">
          <select value={action.type} onChange={(e) => updateAction({ type: e.target.value })}>
            {ACTION_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
          </select>
        </HotspotRow>

        {action.type === "open_url" && (
          <HotspotRow label="URL">
            <input type="url" value={action.url ?? ""} onChange={(e) => updateAction({ url: e.target.value })} placeholder="https://example.com" />
          </HotspotRow>
        )}

        {action.type === "play_tour_step" && (
          <HotspotRow label="Step">
            <select value={action.tourStepId ?? ""} onChange={(e) => updateAction({ tourStepId: e.target.value || null })}>
              <option value="">Select tour step</option>
              {tourSteps.map((step) => <option key={step.localId} value={step.localId}>{step.title || step.localId}</option>)}
            </select>
          </HotspotRow>
        )}

        {action.type === "toggle_variant" && (
          <>
            <HotspotRow label="Color">
              <select value={action.variantColorId ?? ""} onChange={(e) => updateAction({ variantColorId: e.target.value || null })}>
                <option value="">No color</option>
                {colors.map((color) => <option key={color.id} value={color.id}>{color.label}</option>)}
              </select>
            </HotspotRow>
            <HotspotRow label="Material">
              <select value={action.variantMaterialId ?? ""} onChange={(e) => updateAction({ variantMaterialId: e.target.value || null })}>
                <option value="">No material</option>
                {materials.map((mat) => <option key={mat.id} value={mat.id}>{mat.label}</option>)}
              </select>
            </HotspotRow>
          </>
        )}

        {actionErrors.length > 0 && (
          <ul className="pe-hotspot-validation" role="alert">
            {actionErrors.map((error) => <li key={error}>{error}</li>)}
          </ul>
        )}
        {showActionPreview && <ActionPreview hotspot={hotspot} action={action} />}
      </HotspotGroup>

      <HotspotGroup
        title="Focus"
        action={
          <>
            <EditorIconButton aria-label="Set focus from current camera" tooltip="Set focus from current camera" onClick={setFocusFromCurrentCamera} disabled={!currentCameraState?.position}>
              <Camera size={14} strokeWidth={2} />
            </EditorIconButton>
            <EditorIconButton aria-label="Preview hotspot focus" tooltip="Preview hotspot focus" onClick={() => previewHotspot(localId, "focus")}>
              <Eye size={14} strokeWidth={2} />
            </EditorIconButton>
          </>
        }
      >
        <HotspotToggle checked={focus.enabled !== false} label="Focus first" onChange={(checked) => updateFocus({ enabled: checked })} />
      </HotspotGroup>

      <details className="pe-hotspot-advanced">
        <summary>Anchor</summary>
        <div className="pe-hotspot-placement-data">
          <HotspotRow label="Move">
            <select value={focus.transitionPreset} onChange={(e) => updateFocus({ transitionPreset: e.target.value })}>
              {TRANSITIONS.map((transition) => <option key={transition.value} value={transition.value}>{transition.label}</option>)}
            </select>
          </HotspotRow>
          <HotspotSlider label="Duration" max="4000" min="300" step="100" value={focus.durationMs} valueLabel={`${focus.durationMs}ms`} onChange={(value) => updateFocus({ durationMs: value })} />
        </div>
        <div className="pe-hotspot-placement-data">
          <span>{getAnchorLabel(hotspot, anchorStatus)}</span>
          {anchorStatus?.resolved === false && (
            <small className="pe-hotspot-anchor-warning">
              Anchor could not resolve on the current model. Using fallback world position.
            </small>
          )}
          <code>[{marker.position.map((v) => Number(v).toFixed(2)).join(", ")}]</code>
          {marker.objectName && <small>Object: {marker.objectName}</small>}
          {marker.materialName && <small>Material: {marker.materialName}</small>}
        </div>
      </details>
    </div>
  );
}

function HotspotGroup({ action = null, children, title }) {
  return (
    <section className="pe-hotspot-edit-group">
      <div className="pe-hotspot-edit-group__header">
        <h3 className="pe-panel-title">{title}</h3>
        {action ? <div className="pe-hotspot-edit-group__actions">{action}</div> : null}
      </div>
      <div className="pe-hotspot-edit-group__body">{children}</div>
    </section>
  );
}

function HotspotRow({ children, label }) {
  return (
    <label className="pe-hotspot-edit-row">
      <span>{label}</span>
      {children}
    </label>
  );
}

function HotspotTextArea({ label, onChange, placeholder, value }) {
  return (
    <label className="pe-hotspot-edit-row pe-hotspot-edit-row--textarea">
      <span>{label}</span>
      <textarea rows={2} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={2000} />
    </label>
  );
}

function HotspotToggle({ checked, label, onChange }) {
  return (
    <label className="pe-hotspot-edit-toggle">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

function HotspotSlider({ label, max, min, onChange, step, value, valueLabel }) {
  return (
    <label className="pe-hotspot-edit-row pe-hotspot-edit-row--slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
      <strong>{valueLabel}</strong>
    </label>
  );
}

function ActionPreview({ action, hotspot }) {
  const title = action.title || hotspot.title || "Hotspot";
  const body = action.body || hotspot.description || "No content configured.";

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
      {action.type === "open_url" && <p className="pe-hotspot-action-preview-note">Opens {action.url || "the configured URL"} after focus.</p>}
      {action.type === "play_tour_step" && <p className="pe-hotspot-action-preview-note">Continues to {action.tourStepId || "a selected tour step"} after focus.</p>}
      {action.type === "toggle_variant" && <p className="pe-hotspot-action-preview-note">Applies the selected color/material variant after focus.</p>}
      {action.type === "none" && <p className="pe-hotspot-action-preview-note">No extra action. Camera focus only.</p>}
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

function validateAction(action, { colors, materials, tourSteps }) {
  const errors = [];
  if (action.type === "open_url") {
    if (!action.url) {
      errors.push("URL is required.");
    } else if (!isSafeUrl(action.url)) {
      errors.push("URL must start with http:// or https://.");
    }
  }
  if (action.type === "play_tour_step") {
    if (!action.tourStepId) {
      errors.push("Select a tour step.");
    } else if (!tourSteps.some((step) => step.localId === action.tourStepId || step.id === action.tourStepId)) {
      errors.push("Selected tour step no longer exists.");
    }
  }
  if (action.type === "toggle_variant") {
    if (!action.variantColorId && !action.variantMaterialId) {
      errors.push("Select at least one color or material.");
    }
    if (action.variantColorId && !colors.some((color) => color.id === action.variantColorId)) {
      errors.push("Selected color no longer exists.");
    }
    if (action.variantMaterialId && !materials.some((material) => material.id === action.variantMaterialId)) {
      errors.push("Selected material no longer exists.");
    }
  }
  return errors;
}

function isSafeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
