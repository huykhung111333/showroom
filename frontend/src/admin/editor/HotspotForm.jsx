import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, Eye, ImageOff, RotateCcw, X } from "lucide-react";
import { getAnchorLabel } from "../../canvas/hotspotAnchors";
import { listHotspotLayers } from "../../canvas/hotspotLayers";
import { normalizeFocus } from "../../canvas/hotspotSchema";
import { RichBodyText } from "../../canvas/RichBodyText";
import { loadAdminAssets } from "../adminApi";
import { computeHotspotCameraPosition, useProductEditorStore } from "../../stores/useProductEditorStore";
import { EditorIconButton } from "./EditorIconButton";

const ACTION_TYPES = [
  { value: "show_panel", labelKey: "hotspotForm.actionTypes.showPanel" },
  { value: "show_callout", labelKey: "hotspotForm.actionTypes.showCallout" },
  { value: "open_url", labelKey: "hotspotForm.actionTypes.openUrl" },
  { value: "play_tour_step", labelKey: "hotspotForm.actionTypes.playTourStep" },
  { value: "toggle_variant", labelKey: "hotspotForm.actionTypes.toggleVariant" },
  { value: "none", labelKey: "hotspotForm.actionTypes.none" },
];

const TRANSITIONS = [
  { value: "smooth_orbit", labelKey: "hotspotForm.transitions.smoothOrbit" },
  { value: "dolly_in", labelKey: "hotspotForm.transitions.dollyIn" },
  { value: "fly_in", labelKey: "hotspotForm.transitions.flyIn" },
  { value: "cut", labelKey: "hotspotForm.transitions.cut" },
];

const EASINGS = [
  { value: "smooth", labelKey: "hotspotForm.easings.smooth" },
  { value: "ease_out", labelKey: "hotspotForm.easings.easeOut" },
  { value: "linear", labelKey: "hotspotForm.easings.linear" },
  { value: "back", labelKey: "hotspotForm.easings.back" },
];

const MARKER_SIZES = [
  { value: "s", labelKey: "hotspotForm.sizes.s" },
  { value: "m", labelKey: "hotspotForm.sizes.m" },
  { value: "l", labelKey: "hotspotForm.sizes.l" },
];

const MARKER_ANIMATIONS = [
  { value: "pulse", labelKey: "hotspotForm.animations.pulse" },
  { value: "none", labelKey: "hotspotForm.animations.none" },
  { value: "ring", labelKey: "hotspotForm.animations.ring" },
];

const VISIBILITY_MODES = [
  { value: "always", labelKey: "hotspotForm.visibilityModes.always" },
  { value: "variant", labelKey: "hotspotForm.visibilityModes.variant" },
  { value: "tour_step", labelKey: "hotspotForm.visibilityModes.tourStep" },
  { value: "distance", labelKey: "hotspotForm.visibilityModes.distance" },
];

export function HotspotForm({ localId }) {
  const { t } = useTranslation("editor");
  const hotspot = useProductEditorStore((s) =>
    s.draftConfig.hotspots?.find((h) => (h.localId ?? h.id) === localId),
  );
  const adminApiKey = useProductEditorStore((s) => s.adminApiKey);
  const allHotspots = useProductEditorStore((s) => s.draftConfig.hotspots);
  const existingLayers = useMemo(() => listHotspotLayers(allHotspots), [allHotspots]);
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
  const focus = normalizeFocus(hotspot.focus ?? {}, hotspot);
  const markerStyle = normalizeStyle(hotspot);
  const visibilityRule = normalizeVisibilityRule(hotspot);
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

  function updateMedia(patch) {
    updateAction({ media: { ...action.media, ...patch } });
  }

  function updateRichBody(value) {
    updateAction({ richBody: value });
  }

  function updateLayer(value) {
    const trimmed = value.trim();
    updateHotspot(localId, { layerId: trimmed || null });
  }

  function updateVisibilityRule(patch) {
    updateHotspot(localId, { visibilityRule: { ...visibilityRule, ...patch } });
  }

  function updateStyle(patch) {
    // Preserve the rest of marker (anchor, position, …) — only merge into style.
    const currentMarker = hotspot.marker ?? {};
    const currentStyle = currentMarker.style ?? {};
    updateHotspot(localId, {
      marker: { ...currentMarker, style: { ...currentStyle, ...patch } },
    });
  }

  function setFocusFromCurrentCamera() {
    if (!currentCameraState?.position) return;
    updateFocus({
      enabled: true,
      cameraPosition: currentCameraState.position,
      target: currentCameraState.target ?? marker.position,
      customized: true,
    });
  }

  function resetFocusToDefault() {
    updateFocus({
      cameraPosition: computeHotspotCameraPosition(marker.position, marker.normal),
      target: marker.position,
      customized: false,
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
      <HotspotGroup title={t("hotspotForm.content")}>
        <HotspotRow label={t("hotspotForm.titleLabel")}>
          <input value={hotspot.title ?? ""} onChange={(e) => updateTitle(e.target.value)} placeholder={t("hotspotForm.titlePlaceholder")} maxLength={200} />
        </HotspotRow>
        <HotspotRow label={t("hotspotForm.layer")}>
          <input
            list={`hotspot-layers-${localId}`}
            value={hotspot.layerId ?? ""}
            onChange={(e) => updateLayer(e.target.value)}
            placeholder={t("hotspotForm.layerPlaceholder")}
            maxLength={60}
          />
          <datalist id={`hotspot-layers-${localId}`}>
            {existingLayers.map((layerId) => <option key={layerId} value={layerId} />)}
          </datalist>
        </HotspotRow>
      </HotspotGroup>

      <HotspotGroup title={t("hotspotForm.markerStyle")}>
        <HotspotRow label={t("hotspotForm.styleColor")}>
          <span className="pe-hotspot-color-row">
            <input type="color" value={markerStyle.color || "#f97316"} onChange={(e) => updateStyle({ color: e.target.value })} />
            {markerStyle.color && (
              <button type="button" className="pe-hotspot-color-reset" onClick={() => updateStyle({ color: null })}>{t("hotspotForm.styleColorReset")}</button>
            )}
          </span>
        </HotspotRow>
        <HotspotRow label={t("hotspotForm.styleSize")}>
          <select value={markerStyle.size} onChange={(e) => updateStyle({ size: e.target.value })}>
            {MARKER_SIZES.map((size) => <option key={size.value} value={size.value}>{t(size.labelKey)}</option>)}
          </select>
        </HotspotRow>
        <HotspotRow label={t("hotspotForm.styleAnimation")}>
          <select value={markerStyle.idleAnimation} onChange={(e) => updateStyle({ idleAnimation: e.target.value })}>
            {MARKER_ANIMATIONS.map((anim) => <option key={anim.value} value={anim.value}>{t(anim.labelKey)}</option>)}
          </select>
        </HotspotRow>
      </HotspotGroup>

      <HotspotGroup
        title={t("hotspotForm.action")}
        action={
          <EditorIconButton aria-label={t("hotspotForm.previewInteraction")} tooltip={t("hotspotForm.previewInteraction")} onClick={previewInteraction}>
            <Eye size={14} strokeWidth={2} />
          </EditorIconButton>
        }
      >
        <HotspotRow label={t("hotspotForm.actionType")}>
          <select value={action.type} onChange={(e) => updateAction({ type: e.target.value })}>
            {ACTION_TYPES.map((type) => <option key={type.value} value={type.value}>{t(type.labelKey)}</option>)}
          </select>
        </HotspotRow>

        {action.type === "open_url" && (
          <HotspotRow label={t("hotspotForm.url")}>
            <input type="url" value={action.url ?? ""} onChange={(e) => updateAction({ url: e.target.value })} placeholder="https://example.com" />
          </HotspotRow>
        )}

        {action.type === "play_tour_step" && (
          <HotspotRow label={t("hotspotForm.step")}>
            <select value={action.tourStepId ?? ""} onChange={(e) => updateAction({ tourStepId: e.target.value || null })}>
              <option value="">{t("hotspotForm.selectTourStep")}</option>
              {tourSteps.map((step) => <option key={step.localId} value={step.localId}>{step.title || step.localId}</option>)}
            </select>
          </HotspotRow>
        )}

        {action.type === "toggle_variant" && (
          <>
            <HotspotRow label={t("hotspotForm.color")}>
              <select value={action.variantColorId ?? ""} onChange={(e) => updateAction({ variantColorId: e.target.value || null })}>
                <option value="">{t("hotspotForm.noColor")}</option>
                {colors.map((color) => <option key={color.id} value={color.id}>{color.label}</option>)}
              </select>
            </HotspotRow>
            <HotspotRow label={t("hotspotForm.material")}>
              <select value={action.variantMaterialId ?? ""} onChange={(e) => updateAction({ variantMaterialId: e.target.value || null })}>
                <option value="">{t("hotspotForm.noMaterial")}</option>
                {materials.map((mat) => <option key={mat.id} value={mat.id}>{mat.label}</option>)}
              </select>
            </HotspotRow>
          </>
        )}

        {actionErrors.length > 0 && (
          <ul className="pe-hotspot-validation" role="alert">
            {actionErrors.map((error) => <li key={error.key}>{t(error.key)}</li>)}
          </ul>
        )}
        {showActionPreview && <ActionPreview hotspot={hotspot} action={action} />}
      </HotspotGroup>

      {(action.type === "show_panel" || action.type === "show_callout") && (
        <HotspotGroup title={t("hotspotForm.media")}>
          <HotspotMediaField adminApiKey={adminApiKey} media={action.media} onChange={updateMedia} />
        </HotspotGroup>
      )}

      {(action.type === "show_panel" || action.type === "show_callout") && (
        <HotspotGroup title={t("hotspotForm.richBody")}>
          <HotspotTextArea label={t("hotspotForm.description")} value={hotspot.description ?? ""} onChange={updateDescription} placeholder={t("hotspotForm.descriptionPlaceholder")} />
          {action.richBody && (
            <p className="pe-hotspot-inline-hint">{t("hotspotForm.descriptionOverriddenHint")}</p>
          )}
          <HotspotTextArea
            label={t("hotspotForm.richBodyLabel")}
            value={action.richBody}
            onChange={updateRichBody}
            placeholder={t("hotspotForm.richBodyPlaceholder")}
          />
          <p className="pe-hotspot-inline-hint">{t("hotspotForm.richBodyHint")}</p>
          {action.richBody && (
            <div className="pe-hotspot-richbody-preview">
              <RichBodyText text={action.richBody} />
            </div>
          )}
        </HotspotGroup>
      )}

      <HotspotGroup title={t("hotspotForm.visibility")}>
        <HotspotRow label={t("hotspotForm.visibilityMode")}>
          <select value={visibilityRule.mode} onChange={(e) => updateVisibilityRule({ mode: e.target.value })}>
            {VISIBILITY_MODES.map((mode) => <option key={mode.value} value={mode.value}>{t(mode.labelKey)}</option>)}
          </select>
        </HotspotRow>

        {visibilityRule.mode === "variant" && (
          <>
            <HotspotRow label={t("hotspotForm.color")}>
              <select value={visibilityRule.variantColorId ?? ""} onChange={(e) => updateVisibilityRule({ variantColorId: e.target.value || null })}>
                <option value="">{t("hotspotForm.noColor")}</option>
                {colors.map((color) => <option key={color.id} value={color.id}>{color.label}</option>)}
              </select>
            </HotspotRow>
            <HotspotRow label={t("hotspotForm.material")}>
              <select value={visibilityRule.variantMaterialId ?? ""} onChange={(e) => updateVisibilityRule({ variantMaterialId: e.target.value || null })}>
                <option value="">{t("hotspotForm.noMaterial")}</option>
                {materials.map((mat) => <option key={mat.id} value={mat.id}>{mat.label}</option>)}
              </select>
            </HotspotRow>
            {!visibilityRule.variantColorId && !visibilityRule.variantMaterialId && (
              <p className="pe-hotspot-inline-hint">{t("hotspotForm.visibilityVariantHint")}</p>
            )}
          </>
        )}

        {visibilityRule.mode === "tour_step" && (
          <HotspotRow label={t("hotspotForm.step")}>
            <select value={visibilityRule.tourStepId ?? ""} onChange={(e) => updateVisibilityRule({ tourStepId: e.target.value || null })}>
              <option value="">{t("hotspotForm.selectTourStep")}</option>
              {tourSteps.map((step) => <option key={step.localId} value={step.localId}>{step.title || step.localId}</option>)}
            </select>
          </HotspotRow>
        )}

        {visibilityRule.mode === "distance" && (
          <>
            <HotspotSlider
              label={t("hotspotForm.maxDistance")}
              max="30"
              min="0"
              step="0.5"
              value={visibilityRule.maxDistance}
              valueLabel={visibilityRule.maxDistance > 0 ? `${visibilityRule.maxDistance}m` : t("hotspotForm.maxDistanceUnlimited")}
              onChange={(value) => updateVisibilityRule({ maxDistance: value })}
            />
            <p className="pe-hotspot-inline-hint">{t("hotspotForm.visibilityDistanceHint")}</p>
          </>
        )}
      </HotspotGroup>

      <HotspotGroup
        title={t("hotspotForm.focus")}
        action={
          <>
            <EditorIconButton aria-label={t("hotspotForm.setFocusFromCamera")} tooltip={t("hotspotForm.setFocusFromCamera")} onClick={setFocusFromCurrentCamera} disabled={!currentCameraState?.position}>
              <Camera size={14} strokeWidth={2} />
            </EditorIconButton>
            <EditorIconButton aria-label={t("hotspotForm.previewFocus")} tooltip={t("hotspotForm.previewFocus")} onClick={() => previewHotspot(localId, "focus")}>
              <Eye size={14} strokeWidth={2} />
            </EditorIconButton>
          </>
        }
      >
        <HotspotToggle checked={focus.enabled !== false} label={t("hotspotForm.focusFirst")} onChange={(checked) => updateFocus({ enabled: checked })} />
        {focus.customized && (
          <p className="pe-hotspot-inline-hint pe-hotspot-focus-customized">
            <span>{t("hotspotForm.focusCustomized")}</span>
            <button type="button" className="pe-hotspot-focus-reset" onClick={resetFocusToDefault}>
              <RotateCcw size={12} strokeWidth={2} />
              {t("hotspotForm.focusReset")}
            </button>
          </p>
        )}
      </HotspotGroup>

      {focus.enabled !== false && (
        <HotspotGroup title={t("hotspotForm.cameraTransition")}>
          <HotspotRow label={t("hotspotForm.move")}>
            <select value={focus.transitionPreset} onChange={(e) => updateFocus({ transitionPreset: e.target.value })}>
              {TRANSITIONS.map((transition) => <option key={transition.value} value={transition.value}>{t(transition.labelKey)}</option>)}
            </select>
          </HotspotRow>
          <HotspotRow label={t("hotspotForm.easing")}>
            <select value={focus.easingId} onChange={(e) => updateFocus({ easingId: e.target.value })}>
              {EASINGS.map((easing) => <option key={easing.value} value={easing.value}>{t(easing.labelKey)}</option>)}
            </select>
          </HotspotRow>
          <HotspotSlider label={t("hotspotForm.duration")} max="4000" min="300" step="100" value={focus.durationMs} valueLabel={`${focus.durationMs}ms`} onChange={(value) => updateFocus({ durationMs: value })} />
        </HotspotGroup>
      )}

      <details className="pe-hotspot-advanced">
        <summary>{t("hotspotForm.anchor")}</summary>
        <div className="pe-hotspot-placement-data">
          <span>{getAnchorLabel(hotspot, anchorStatus)}</span>
          {anchorStatus?.resolved === false && (
            <small className="pe-hotspot-anchor-warning">
              {t("hotspotForm.anchorFallbackWarning")}
            </small>
          )}
          <code>[{marker.position.map((v) => Number(v).toFixed(2)).join(", ")}]</code>
          {marker.objectName && <small>{t("hotspotForm.object", { name: marker.objectName })}</small>}
          {marker.materialName && <small>{t("hotspotForm.materialName", { name: marker.materialName })}</small>}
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

function HotspotMediaField({ adminApiKey, media, onChange }) {
  const { t } = useTranslation("editor");
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [library, setLibrary] = useState({ items: [], loading: false, loaded: false, error: null });
  const fetchedRef = useRef(false);

  useEffect(() => {
    if (!expanded || fetchedRef.current || !adminApiKey) return undefined;
    fetchedRef.current = true;
    let active = true;
    setLibrary((state) => ({ ...state, loading: true, error: null }));
    loadAdminAssets(adminApiKey, {
      kind: "IMAGE",
      status: "READY",
      limit: 48,
      excludePreviewOutputs: true,
      tags: ["HOTSPOT_MEDIA", "CAPTURE", "PRODUCT_GALLERY"],
    })
      .then((items) => {
        if (!active) return;
        setLibrary({ items: Array.isArray(items) ? items : [], loading: false, loaded: true, error: null });
      })
      .catch((error) => {
        if (!active) return;
        setLibrary({ items: [], loading: false, loaded: true, error });
      });
    return () => { active = false; };
  }, [adminApiKey, expanded]);

  const selectedAsset = library.items.find((asset) => asset.key === media.assetKey) ?? null;
  const filtered = library.items.filter((asset) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return [asset.key, asset.metadata?.name, asset.id].filter(Boolean).join(" ").toLowerCase().includes(needle);
  });

  function choose(asset) {
    // assetKey is the only trusted representation; the server resolves it to
    // a public URL at serve time (see hotspotMedia.js resolveHotspotMediaUrls).
    onChange({ type: "image", assetKey: asset.key });
    setExpanded(false);
  }

  function clear() {
    onChange({ type: "none", assetKey: "" });
  }

  return (
    <div className="pe-hotspot-media-field">
      {media.assetKey ? (
        <div className="pe-hotspot-media-current">
          <span className="pe-hotspot-media-thumb">
            {selectedAsset?.publicUrl ? <img alt="" src={selectedAsset.publicUrl} /> : <ImageOff size={16} strokeWidth={1.7} />}
          </span>
          <div className="pe-hotspot-media-info">
            <strong>{t("hotspotForm.mediaSelected")}</strong>
            <code>{media.assetKey}</code>
          </div>
          <EditorIconButton aria-label={t("hotspotForm.mediaClear")} tooltip={t("hotspotForm.mediaClear")} tone="danger" onClick={clear}>
            <X size={14} strokeWidth={2} />
          </EditorIconButton>
        </div>
      ) : (
        <p className="pe-muted">{t("hotspotForm.mediaNone")}</p>
      )}

      {media.assetKey && (
        <HotspotRow label={t("hotspotForm.mediaAlt")}>
          <input value={media.alt ?? ""} onChange={(e) => onChange({ alt: e.target.value })} placeholder={t("hotspotForm.mediaAltPlaceholder")} maxLength={300} />
        </HotspotRow>
      )}

      <button type="button" className="pe-btn pe-btn--xs" onClick={() => setExpanded((v) => !v)}>
        {t("hotspotForm.mediaChoose")}
      </button>

      {expanded && (
        <div className="pe-hotspot-media-picker">
          <input
            className="pe-asset-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("hotspotForm.mediaSearch")}
            aria-label={t("hotspotForm.mediaSearch")}
          />
          {library.loading && <p className="pe-muted">{t("hotspotForm.mediaLoading")}</p>}
          {library.error && <p className="pe-error" role="alert">{t("hotspotForm.mediaLoadFailed")}</p>}
          {!library.loading && !library.error && filtered.length === 0 && (
            <p className="pe-muted">{t("hotspotForm.mediaNoImages")}</p>
          )}
          {filtered.length > 0 && (
            <div className="pe-hotspot-media-grid">
              {filtered.map((asset) => (
                <button key={asset.id} type="button" className="pe-hotspot-media-grid__item" onClick={() => choose(asset)}>
                  {asset.publicUrl ? <img alt="" src={asset.publicUrl} /> : <ImageOff size={16} strokeWidth={1.7} />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ActionPreview({ action, hotspot }) {
  const { t } = useTranslation("editor");
  const title = action.title || hotspot.title || t("hotspotForm.defaultTitle");
  const body = action.body || hotspot.description || t("hotspotForm.noContentConfigured");

  return (
    <div className="pe-hotspot-action-preview" role="status">
      <strong>{t("hotspotForm.interactionPreview")}</strong>
      {action.type === "show_panel" && (
        <div className="pe-hotspot-action-preview-panel">
          <span>{t("hotspotForm.actionTypes.showPanel")}</span>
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
      {action.type === "open_url" && <p className="pe-hotspot-action-preview-note">{t("hotspotForm.previewOpensUrl", { url: action.url || t("hotspotForm.theConfiguredUrl") })}</p>}
      {action.type === "play_tour_step" && <p className="pe-hotspot-action-preview-note">{t("hotspotForm.previewContinuesTo", { step: action.tourStepId || t("hotspotForm.aSelectedTourStep") })}</p>}
      {action.type === "toggle_variant" && <p className="pe-hotspot-action-preview-note">{t("hotspotForm.previewAppliesVariant")}</p>}
      {action.type === "none" && <p className="pe-hotspot-action-preview-note">{t("hotspotForm.previewNoExtraAction")}</p>}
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

function normalizeStyle(hotspot) {
  const style = hotspot.marker?.style ?? {};
  return {
    color: style.color ?? null,
    size: ["s", "m", "l"].includes(style.size) ? style.size : "m",
    idleAnimation: ["pulse", "none", "ring"].includes(style.idleAnimation) ? style.idleAnimation : "pulse",
  };
}

function normalizeVisibilityRule(hotspot) {
  const rule = hotspot.visibilityRule;
  const source = typeof rule === "string" ? { mode: rule } : (rule && typeof rule === "object" ? rule : {});
  const maxDistance = Number(source.maxDistance);
  return {
    mode: ["always", "variant", "tour_step", "distance"].includes(source.mode) ? source.mode : "always",
    variantColorId: typeof source.variantColorId === "string" ? source.variantColorId : null,
    variantMaterialId: typeof source.variantMaterialId === "string" ? source.variantMaterialId : null,
    tourStepId: typeof source.tourStepId === "string" ? source.tourStepId : null,
    maxDistance: Number.isFinite(maxDistance) && maxDistance >= 0 ? maxDistance : 0,
  };
}

function normalizeAction(hotspot) {
  const legacyType = hotspot.actionType === "show_text" ? "show_panel" : hotspot.actionType;
  const media = hotspot.action?.media ?? {};
  return {
    type: hotspot.action?.type ?? legacyType ?? "show_panel",
    title: hotspot.action?.title ?? "",
    body: hotspot.action?.body ?? "",
    url: hotspot.action?.url ?? hotspot.url ?? "",
    variantColorId: hotspot.action?.variantColorId ?? null,
    variantMaterialId: hotspot.action?.variantMaterialId ?? null,
    tourStepId: hotspot.action?.tourStepId ?? null,
    media: {
      type: ["none", "image", "video"].includes(media.type) ? media.type : "none",
      assetKey: typeof media.assetKey === "string" ? media.assetKey : "",
      alt: typeof media.alt === "string" ? media.alt : "",
    },
    richBody: typeof hotspot.action?.richBody === "string" ? hotspot.action.richBody : "",
  };
}

function validateAction(action, { colors, materials, tourSteps }) {
  const errors = [];
  if (action.type === "open_url") {
    if (!action.url) {
      errors.push({ key: "hotspotForm.errors.urlRequired" });
    } else if (!isSafeUrl(action.url)) {
      errors.push({ key: "hotspotForm.errors.urlMustBeHttp" });
    }
  }
  if (action.type === "play_tour_step") {
    if (!action.tourStepId) {
      errors.push({ key: "hotspotForm.errors.selectTourStep" });
    } else if (!tourSteps.some((step) => step.localId === action.tourStepId || step.id === action.tourStepId)) {
      errors.push({ key: "hotspotForm.errors.tourStepMissing" });
    }
  }
  if (action.type === "toggle_variant") {
    if (!action.variantColorId && !action.variantMaterialId) {
      errors.push({ key: "hotspotForm.errors.selectColorOrMaterial" });
    }
    if (action.variantColorId && !colors.some((color) => color.id === action.variantColorId)) {
      errors.push({ key: "hotspotForm.errors.colorMissing" });
    }
    if (action.variantMaterialId && !materials.some((material) => material.id === action.variantMaterialId)) {
      errors.push({ key: "hotspotForm.errors.materialMissing" });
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
