export function applySpawnCameraPose(camera, spawnPoint) {
  const position = spawnPoint?.position;
  const direction = spawnPoint?.direction;
  if (!isVector3(position) || !isVector3(direction) || direction.every((value) => value === 0)) {
    throw new Error("A valid spawn position and direction are required for thumbnail capture");
  }

  camera.position.set(...position);
  camera.lookAt(
    position[0] + direction[0],
    position[1] + direction[1],
    position[2] + direction[2],
  );
  camera.updateMatrixWorld(true);
}

export async function captureThumbnailAtSpawn({ camera, gl, scene, spawnPoint }) {
  if (!camera || !gl?.domElement || !scene) throw new Error("Canvas is not ready for thumbnail capture");

  const savedPosition = camera.position.toArray();
  const savedQuaternion = camera.quaternion.toArray();
  try {
    applySpawnCameraPose(camera, spawnPoint);
    gl.render(scene, camera);
    await nextPaint();
    gl.render(scene, camera);
    return await canvasToBlob(gl.domElement);
  } finally {
    camera.position.fromArray(savedPosition);
    camera.quaternion.fromArray(savedQuaternion);
    camera.updateMatrixWorld(true);
    gl.render(scene, camera);
  }
}

function isVector3(value) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

function nextPaint() {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Failed to capture canvas as image")), "image/png");
  });
}
