import { VSMShadowMap } from "three";

// Single source of truth for render-pipeline settings that were previously
// duplicated (and had drifted) across the showroom-v2 viewer/editor and the
// single-product viewer/editor: each of the four <Canvas> mount points set
// its own shadow-map type, and the product side already used a lower ambient
// default (0.6) than the showroom side (0.8) with no reason for the gap.
// Physical framing (FOV) stays per-context since a product close-up and a
// room walkthrough legitimately want different fields of view.
//
// PCFSoftShadowMap is deprecated as of three.js r180ish: the renderer now
// silently ignores it and falls back to hard-edged PCFShadowMap (confirmed
// via a live console warning while verifying this change), so it would have
// been a no-op fix. VSMShadowMap is the current soft-shadow technique; it
// isn't supported for PointLights, but nothing in this codebase casts
// shadows from a PointLight (only DirectionalLight, verified by search).
export const SHADOW_MAP_TYPE = VSMShadowMap;

// Neither the r3f defaults nor any existing Canvas set this explicitly, so
// bright surfaces (e.g. window/glass materials) had no headroom and clipped
// to flat white. A same value everywhere gives one deliberate exposure
// decision that shows up consistently across the product and showroom scenes.
export const RENDERER_EXPOSURE = 0.9;

// Was 0.8 in the showroom-v2 stack (store default, ShowroomV2Scene fallback,
// LightingPanel fallback) vs 0.6 already established across the product
// viewer/editor stack (ProductViewerScene, EditorScene, SettingsPanel). 0.8
// was the outlier, not a considered choice — align on the value already
// proven out on the product side.
export const DEFAULT_AMBIENT_INTENSITY = 0.6;

// Same story as ambient: showroom-v2 used 1.2, product side used 1.0.
export const DEFAULT_DIR_INTENSITY = 1.0;

// Public showroom walkthrough camera. Matches the showroom editor's own
// startCamera.fov (useShowroomEditorStore.js) — the viewer had drifted to 75,
// noticeably wider than what the editor itself previews with.
export const SHOWROOM_VIEWER_FOV = 60;

// Keep the public backdrop compact enough for its 200-unit camera far plane.
// The editor can orbit out to 160 units, so its Infinite Studio needs a larger
// sphere to keep the renderer clear color out of view at maximum zoom.
export const STUDIO_BACKDROP_RADIUS = 60;
export const EDITOR_STUDIO_BACKDROP_RADIUS = 180;

// ── Fully-tunable showroom lighting rig ─────────────────────────────────────
// Every showroom-v2 light source (ambient/hemisphere, key, fill, and the
// no-HDR environment fallback) is independently enable-able and tunable from
// the admin Lighting panel via lightingConfig. These are only the fallback
// values read when a showroom hasn't overridden a given field — the same
// `field ?? DEFAULT` pattern already used for ambientIntensity/dirIntensity.

// Hemisphere light replaced the old flat ambientLight: it shades top vs.
// bottom differently (sky color from above, ground color from below), which
// gives surfaces underneath objects some falloff instead of every face
// reading the exact same flat brightness regardless of orientation.
export const DEFAULT_AMBIENT_SKY_COLOR = "#ffffff";
export const DEFAULT_AMBIENT_GROUND_COLOR = "#3a3f47";

export const DEFAULT_KEY_LIGHT_COLOR = "#ffffff";
export const DEFAULT_KEY_LIGHT_POSITION = Object.freeze([5, 10, 5]);

export const DEFAULT_FILL_LIGHT_INTENSITY = 0.35;
export const DEFAULT_FILL_LIGHT_COLOR = "#ffffff";
export const DEFAULT_FILL_LIGHT_POSITION = Object.freeze([-5, 6, -5]);

// Only used when a showroom has no HDR assigned (DefaultStudioEnvironment's
// procedural IBL fallback). Kept separate from environmentConfig.intensity
// (which tunes a *real* assigned HDR) so a showroom that never touches this
// field renders identically to before this control existed.
export const DEFAULT_STUDIO_ENVIRONMENT_INTENSITY = 0.35;
