import assert from "node:assert/strict";
import test from "node:test";
import { enableModelShadows } from "../src/canvas/modelShadows.js";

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
