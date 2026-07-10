const PIN_SIZES = ["s", "m", "l"];
const PIN_ANIMATIONS = ["pulse", "none", "ring"];
const PIN_SHAPES = ["dot", "numbered", "icon", "label"];
const HEX_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

// Map a hotspot's marker.style onto the pin's variant classes and CSS custom
// properties. Pure (no JSX) so it can be unit-tested without a renderer;
// unknown enum values fall back to the defaults so legacy/partial styles stay
// safe.
export function resolveHotspotPinStyle(style = {}) {
  const size = PIN_SIZES.includes(style?.size) ? style.size : "m";
  const idle = PIN_ANIMATIONS.includes(style?.idleAnimation) ? style.idleAnimation : "pulse";
  const shape = PIN_SHAPES.includes(style?.shape) ? style.shape : "dot";
  const cssVars = {};
  if (typeof style?.color === "string" && HEX_PATTERN.test(style.color)) {
    cssVars["--hotspot-color"] = style.color;
  }
  return { className: `is-size-${size} is-anim-${idle} is-shape-${shape}`, cssVars };
}
