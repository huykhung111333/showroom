import assert from "node:assert/strict";
import test from "node:test";
import { Object3D, Vector3 } from "three";
import {
  createMeshSurfaceAnchor,
  resolveHotspotAnchor,
  selectFrontFacingHit,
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

// selectFrontFacingHit — placement must land on the surface facing the camera,
// never an interior/back face (the "hotspot xuyên tường" bug). Camera sits at
// +z looking toward the origin.
const CAMERA = { position: new Vector3(0, 0, 5) };
const BACK_HIT = { point: new Vector3(0, 0, 2), worldNormal: new Vector3(0, 0, -1) }; // faces away
const FRONT_HIT = { point: new Vector3(0, 0, -2), worldNormal: new Vector3(0, 0, 1) }; // faces camera

test("selectFrontFacingHit skips a nearer back face and returns the front-facing hit", () => {
  assert.equal(selectFrontFacingHit([BACK_HIT, FRONT_HIT], CAMERA), FRONT_HIT);
});

test("selectFrontFacingHit returns the first hit when it already faces the camera", () => {
  assert.equal(selectFrontFacingHit([FRONT_HIT, BACK_HIT], CAMERA), FRONT_HIT);
});

test("selectFrontFacingHit returns null when every hit faces away", () => {
  assert.equal(selectFrontFacingHit([BACK_HIT], CAMERA), null);
});

test("selectFrontFacingHit derives the world normal from face + object matrix", () => {
  const object = new Object3D();
  object.updateMatrixWorld(true);
  const hit = { point: new Vector3(0, 0, 1), face: { normal: new Vector3(0, 0, 1) }, object };
  assert.equal(selectFrontFacingHit([hit], CAMERA), hit);
});

test("selectFrontFacingHit guards against empty or missing input", () => {
  assert.equal(selectFrontFacingHit([], CAMERA), null);
  assert.equal(selectFrontFacingHit(null, CAMERA), null);
  assert.equal(selectFrontFacingHit([FRONT_HIT], null), null);
});
