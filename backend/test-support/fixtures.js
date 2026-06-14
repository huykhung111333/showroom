/**
 * Minimal valid Radiance RGBE HDR file (1×1 white pixel).
 * Satisfies both the backend header check (#?RADIANCE) and Three.js HDRLoader,
 * which requires FORMAT and dimension lines in addition to the magic header.
 * Pixel: R=255 G=255 B=255 E=128 → decoded (1.0, 1.0, 1.0) white.
 */
export function hdrFixture() {
  const header = Buffer.from("#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 1\n", "ascii");
  const pixel = Buffer.from([0xff, 0xff, 0xff, 0x80]);
  return Buffer.concat([header, pixel]);
}
