// Shared by every OrbitControls-based viewport (product editor, showroom editor) so the
// "don't let the camera swing below the floor" behavior stays identical across editors.
export const ORBIT_MAX_POLAR_ANGLE = Math.PI / 2 - 0.02;
