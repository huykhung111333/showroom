import assert from "node:assert/strict";
import test from "node:test";
import { Object3D, Vector3 } from "three";
import {
  createMeshSurfaceAnchor,
  resolveHotspotAnchor,
} from "../src/canvas/hotspotAnchors.js";

test("resolveHotspotAnchor resolves mesh local position against the current object", () => {
  const root = new Object3D();
  root.name = "Root";
  const mesh = new Object3D();
  mesh.name = "Mesh";
  mesh.position.set(2, 0, 0);
  root.add(mesh);
  root.updateMatrixWorld(true);

  const point = new Vector3(3, 1, 0);
  const anchor = createMeshSurfaceAnchor({
    object: mesh,
    point: point.toArray(),
    normal: [0, 1, 0],
    faceIndex: 1,
    materialName: "Paint",
  });
  const hotspot = {
    marker: {
      position: point.toArray(),
      normal: [0, 1, 0],
      anchor,
    },
  };

  mesh.position.set(4, 0, 0);
  root.updateMatrixWorld(true);
  const resolved = resolveHotspotAnchor(hotspot, root);

  assert.equal(resolved.resolved, true);
  assert.deepEqual(resolved.position.map((v) => Number(v.toFixed(4))), [5, 1, 0]);
});

test("resolveHotspotAnchor falls back when mesh object cannot be found", () => {
  const hotspot = {
    marker: {
      position: [1, 2, 3],
      normal: [0, 1, 0],
      anchor: {
        type: "mesh_surface",
        objectPath: "Missing[0]",
        localPosition: [0, 0, 0],
        localNormal: [0, 1, 0],
        worldPosition: [1, 2, 3],
        worldNormal: [0, 1, 0],
      },
    },
  };

  const resolved = resolveHotspotAnchor(hotspot, new Object3D());

  assert.equal(resolved.resolved, false);
  assert.equal(resolved.reason, "object_not_found");
  assert.deepEqual(resolved.position, [1, 2, 3]);
});
