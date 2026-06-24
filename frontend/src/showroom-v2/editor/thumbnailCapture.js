export function applySpawnCameraPose(camera, spawn) {
  const position = normalizeVector3(spawn?.position, [0, 2, 4]);
  const direction = normalizeVector3(spawn?.direction, [0, 0, -1]);
  const target = [
    position[0] + direction[0],
    position[1] + direction[1],
    position[2] + direction[2],
  ];

  camera.position.set(...position);
  camera.lookAt(...target);
  camera.updateMatrixWorld?.(true);
}

function normalizeVector3(value, fallback) {
  return Array.isArray(value) && value.length === 3 && value.every((entry) => Number.isFinite(Number(entry)))
    ? value.map(Number)
    : fallback;
}
