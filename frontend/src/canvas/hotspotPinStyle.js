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
    cssVars["--hotspot-text-color"] = getContrastTextColor(style.color);
  }
  return { className: `is-size-${size} is-anim-${idle} is-shape-${shape}`, cssVars };
}

function getContrastTextColor(hex) {
  const full = hex.length === 4
    ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
    : hex;
  const r = parseInt(full.slice(1, 3), 16);
  const g = parseInt(full.slice(3, 5), 16);
  const b = parseInt(full.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#111827" : "#ffffff";
}
