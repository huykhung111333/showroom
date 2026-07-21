import assert from "node:assert/strict";
import test from "node:test";
import { analyzeGltfDocument, evaluateModelComplexity } from "../src/lib/modelComplexity.js";

test("counts triangles, primitives, materials, textures, animations, and extensions", () => {
  const result = analyzeGltfDocument({
    accessors: [{ count: 300 }, { count: 120 }, { count: 60 }],
    meshes: [{ primitives: [
      { attributes: { POSITION: 0 }, indices: 1 },
      { attributes: { POSITION: 0 }, indices: 2 },
    ] }],
    materials: [{}, {}],
    textures: [{ source: 0 }],
    images: [{}],
    animations: [{}],
    extensionsUsed: ["KHR_draco_mesh_compression"],
  }, [{ width: 4096, height: 2048 }]);

  assert.equal(result.schemaVersion, 1);
  assert.equal(result.vertices, 600);
  assert.equal(result.triangles, 60);
  assert.equal(result.primitives, 2);
  assert.equal(result.materials, 2);
  assert.equal(result.textures, 1);
  assert.equal(result.totalTexturePixels, 8_388_608);
  assert.equal(result.maxTextureDimension, 4096);
  assert.deepEqual(result.extensions, ["KHR_draco_mesh_compression"]);
});

test("recommended budget warns and hard budget rejects deterministically", () => {
  assert.equal(evaluateModelComplexity({ schemaVersion: 1, triangles: 600_000 }).level, "recommended_exceeded");
  const hard = evaluateModelComplexity({ schemaVersion: 1, triangles: 2_000_001, primitives: 1 });
  assert.equal(hard.level, "hard_exceeded");
  assert.ok(hard.violations.some((item) => item.metric === "triangles"));
  assert.equal(evaluateModelComplexity(null).level, "unknown");
  assert.equal(evaluateModelComplexity({ schemaVersion: 1, analysisStatus: "UNAVAILABLE" }).level, "unknown");
});
