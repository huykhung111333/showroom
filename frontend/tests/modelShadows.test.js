import assert from "node:assert/strict";
import test from "node:test";
import {
  enableModelShadows,
  resolveMeshShadowFlags,
} from "../src/canvas/modelShadows.js";

test("enableModelShadows enables cast and receive shadows on every mesh", () => {
  const meshA = { isMesh: true, castShadow: false, receiveShadow: false };
  const group = { isMesh: false, castShadow: false, receiveShadow: false };
  const meshB = { isMesh: true };
  const root = {
    traverse(callback) {
      [this, meshA, group, meshB].forEach(callback);
    },
  };

  assert.equal(enableModelShadows(root), root);
  assert.equal(meshA.castShadow, true);
  assert.equal(meshA.receiveShadow, true);
  assert.equal(meshB.castShadow, true);
  assert.equal(meshB.receiveShadow, true);
  assert.equal(group.castShadow, false);
  assert.equal(group.receiveShadow, false);
});

test("pass-through mode excludes fully transparent and transmissive meshes", () => {
  for (const material of [
    { transparent: true, opacity: 1 },
    { transparent: false, opacity: 0.5 },
    { transparent: false, opacity: 1, transmission: 0.8 },
  ]) {
    assert.deepEqual(
      resolveMeshShadowFlags(material, { transparentShadowMode: "pass-through" }),
      { castShadow: false, receiveShadow: false },
    );
  }
});

test("pass-through mode keeps opaque and alpha-tested cutout materials casting", () => {
  assert.deepEqual(
    resolveMeshShadowFlags({ transparent: false, opacity: 1 }, { transparentShadowMode: "pass-through" }),
    { castShadow: true, receiveShadow: true },
  );
  assert.deepEqual(
    resolveMeshShadowFlags(
      { transparent: true, opacity: 1, alphaTest: 0.5 },
      { transparentShadowMode: "pass-through" },
    ),
    { castShadow: true, receiveShadow: true },
  );
});

test("mixed material meshes conservatively remain shadow casters", () => {
  const materials = [
    { transparent: true, opacity: 1 },
    { transparent: false, opacity: 1 },
  ];
  assert.deepEqual(
    resolveMeshShadowFlags(materials, { transparentShadowMode: "pass-through" }),
    { castShadow: true, receiveShadow: true },
  );
  assert.deepEqual(
    resolveMeshShadowFlags(
      [{ transparent: true }, { transmission: 1 }],
      { transparentShadowMode: "pass-through" },
    ),
    { castShadow: false, receiveShadow: false },
  );
});

test("enableModelShadows applies the opt-in material policy without changing legacy callers", () => {
  const glass = {
    isMesh: true,
    material: { transparent: true, opacity: 1 },
    castShadow: true,
    receiveShadow: true,
  };
  const wall = {
    isMesh: true,
    material: { transparent: false, opacity: 1 },
    castShadow: false,
    receiveShadow: false,
  };
  const root = {
    traverse(callback) {
      [glass, wall].forEach(callback);
    },
  };

  enableModelShadows(root, { transparentShadowMode: "pass-through" });
  assert.equal(glass.castShadow, false);
  assert.equal(glass.receiveShadow, false);
  assert.equal(wall.castShadow, true);
  assert.equal(wall.receiveShadow, true);

  enableModelShadows(root);
  assert.equal(glass.castShadow, true);
  assert.equal(glass.receiveShadow, true);
});
