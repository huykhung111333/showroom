import assert from "node:assert/strict";
import test from "node:test";
import { Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D } from "three";
import {
  applyViewerModelHighlight,
  cloneViewerHighlightMaterials,
  disposeViewerHighlightMaterials,
} from "../src/showroom-v2/viewerModelHighlight.js";

test("interactive highlight clones shared materials before modifying them", () => {
  const shared = new MeshStandardMaterial({ color: "#663300", emissive: "#000000", emissiveIntensity: 0.05 });
  const root = new Object3D();
  const mesh = new Mesh(undefined, shared);
  root.add(mesh);

  const bindings = cloneViewerHighlightMaterials(root);
  assert.notEqual(mesh.material, shared);
  applyViewerModelHighlight(bindings, true);
  assert.equal(shared.emissive.getHexString(), "000000");
  assert.notEqual(mesh.material.emissive.getHexString(), "000000");
  assert.ok(mesh.material.emissiveIntensity <= 0.1, "hover highlight must stay subtle enough for realistic materials");

  applyViewerModelHighlight(bindings, false);
  assert.equal(mesh.material.emissive.getHexString(), "000000");
  assert.equal(mesh.material.emissiveIntensity, 0.05);
  disposeViewerHighlightMaterials(bindings);
});

test("highlight supports material arrays and softly tints non-emissive materials", () => {
  const standard = new MeshStandardMaterial({ color: "#ffffff" });
  const basic = new MeshBasicMaterial({ color: "#333333" });
  const root = new Object3D();
  const mesh = new Mesh(undefined, [standard, basic]);
  root.add(mesh);

  const bindings = cloneViewerHighlightMaterials(root);
  applyViewerModelHighlight(bindings, true);
  assert.equal(bindings.length, 2);
  assert.notEqual(bindings[1].material.color.getHexString(), "333333");
  applyViewerModelHighlight(bindings, false);
  assert.equal(bindings[1].material.color.getHexString(), "333333");
  disposeViewerHighlightMaterials(bindings);
});

test("black default emissive does not inherit MeshStandardMaterial intensity 1 during hover", () => {
  const material = new MeshStandardMaterial({ color: "#777777", emissive: "#000000" });
  const root = new Object3D();
  root.add(new Mesh(undefined, material));
  const bindings = cloneViewerHighlightMaterials(root);

  assert.equal(bindings[0].baseEmissiveIntensity, 1);
  applyViewerModelHighlight(bindings, true);
  assert.ok(bindings[0].material.emissiveIntensity <= 0.05);
  applyViewerModelHighlight(bindings, false);
  assert.equal(bindings[0].material.emissiveIntensity, 1);
  disposeViewerHighlightMaterials(bindings);
});

test("transparent materials keep their authored color and emission during hover", () => {
  const material = new MeshStandardMaterial({
    color: "#88ccff",
    emissive: "#112233",
    emissiveIntensity: 0.2,
    opacity: 0.45,
    transparent: true,
  });
  const root = new Object3D();
  root.add(new Mesh(undefined, material));
  const bindings = cloneViewerHighlightMaterials(root);

  applyViewerModelHighlight(bindings, true);
  assert.equal(bindings[0].material.color.getHexString(), "88ccff");
  assert.equal(bindings[0].material.emissive.getHexString(), "112233");
  assert.equal(bindings[0].material.emissiveIntensity, 0.2);
  disposeViewerHighlightMaterials(bindings);
});
