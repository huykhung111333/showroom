import assert from "node:assert/strict";
import test from "node:test";
import { resolveGltfDependencyUri } from "../src/lib/previewWorkspace.js";

test("glTF workspace accepts only relative dependencies beneath the source directory", () => {
  assert.deepEqual(resolveGltfDependencyUri("models/chair/scene.gltf", "textures/base.png"), {
    key: "models/chair/textures/base.png", localName: "textures/base.png",
  });
  assert.equal(resolveGltfDependencyUri("models/chair/scene.gltf", "data:image/png;base64,AA=="), null);
});

for (const uri of ["../secret.bin", "/etc/passwd", "https://example.com/a.bin", "file:///tmp/a.bin", "textures\\a.png", "a.bin?x=1"]) {
  test(`glTF workspace rejects unsafe dependency ${uri}`, () => {
    assert.throws(() => resolveGltfDependencyUri("models/chair/scene.gltf", uri), /preview workspace/i);
  });
}
