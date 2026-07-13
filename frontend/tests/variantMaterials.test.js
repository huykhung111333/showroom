import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  prepareVariantMaterials,
  disposeVariantMaterials,
} from "../src/canvas/variantMaterials.js";

// Minimal three-like fakes: a material tracks its own dispose() and clones into
// a fresh independent object, a mesh holds material(s), a root traverses meshes.
function makeMaterial(name) {
  const mat = { name, userData: {}, disposed: false };
  mat.dispose = () => { mat.disposed = true; };
  mat.clone = () => {
    const c = { name, userData: {}, disposed: false };
    c.dispose = () => { c.disposed = true; };
    c.clone = mat.clone;
    return c;
  };
  return mat;
}

function makeRoot(meshes) {
  return { traverse(fn) { for (const mesh of meshes) fn(mesh); } };
}

describe("variantMaterials lifecycle (T19)", () => {
  it("prepareVariantMaterials replaces each mesh material with a tagged clone", () => {
    const original = makeMaterial("Body");
    const mesh = { isMesh: true, material: original };
    prepareVariantMaterials(makeRoot([mesh]));

    assert.notEqual(mesh.material, original, "material is swapped for a clone");
    assert.ok(mesh.material.userData.variantOriginal, "clone is tagged for later disposal");
    assert.equal(original.disposed, false);
  });

  it("disposeVariantMaterials disposes clones but never the shared originals", () => {
    const original = makeMaterial("Body");
    const mesh = { isMesh: true, material: original };
    const root = makeRoot([mesh]);
    prepareVariantMaterials(root);
    const clone = mesh.material;

    disposeVariantMaterials(root);
    assert.equal(clone.disposed, true, "the variant clone is disposed");
    assert.equal(original.disposed, false, "the shared GLTF-cache original is left intact");
  });

  it("disposeVariantMaterials leaves untagged (non-clone) materials alone", () => {
    const raw = makeMaterial("Raw");
    const mesh = { isMesh: true, material: raw };
    disposeVariantMaterials(makeRoot([mesh]));
    assert.equal(raw.disposed, false, "a material we didn't clone is never disposed");
  });

  it("handles multi-material meshes", () => {
    const a = makeMaterial("A");
    const b = makeMaterial("B");
    const mesh = { isMesh: true, material: [a, b] };
    const root = makeRoot([mesh]);
    prepareVariantMaterials(root);
    const [cloneA, cloneB] = mesh.material;

    disposeVariantMaterials(root);
    assert.equal(cloneA.disposed, true);
    assert.equal(cloneB.disposed, true);
    assert.equal(a.disposed, false);
    assert.equal(b.disposed, false);
  });
});
