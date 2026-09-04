import assert from "node:assert/strict";
import { Document, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRONOS_EXTENSIONS } from "@gltf-transform/extensions";
import { draco, meshopt } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { runDerivativeTransformSubprocess } from "../src/lib/assetDerivativeTransformRunner.js";

test("derivative transform runs in a bounded subprocess and returns validated metrics", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "showroom-derivative-runner-"));
  const inputPath = path.join(directory, "input.glb");
  const outputPath = path.join(directory, "output.glb");
  try {
    const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS);
    const document = new Document();
    const buffer = document.createBuffer();
    const positions = document.createAccessor("positions")
      .setType("VEC3")
      .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
      .setBuffer(buffer);
    const primitive = document.createPrimitive().setAttribute("POSITION", positions);
    const mesh = document.createMesh("Mesh").addPrimitive(primitive);
    document.createScene("Scene").addChild(document.createNode("Root").setMesh(mesh));
    await io.write(inputPath, document);

    const result = await runDerivativeTransformSubprocess({
      inputPath,
      outputPath,
      tier: "CONSTRAINED",
      timeoutMs: 20_000,
      maxOldSpaceMb: 256,
    });

    assert.equal(result.recipe.recipeVersion, 1);
    assert.equal(result.before.triangles, 1);
    assert.equal(result.after.triangles, 1);
    const output = await io.read(outputPath);
    assert.equal(output.getRoot().listNodes()[0].getName(), "Root");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("derivative transform rejects output beyond the configured byte limit", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "showroom-derivative-limit-"));
  const inputPath = path.join(directory, "input.glb");
  const outputPath = path.join(directory, "output.glb");
  try {
    const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS);
    const document = new Document();
    document.createScene("empty");
    await io.write(inputPath, document);
    await assert.rejects(() => runDerivativeTransformSubprocess({
      inputPath,
      outputPath,
      tier: "CONSTRAINED",
      timeoutMs: 20_000,
      maxOldSpaceMb: 256,
      maxOutputBytes: 1,
    }), (error) => error.code === "DERIVATIVE_TRANSFORM_OUTPUT_LIMIT");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("derivative transform preserves deterministic child error taxonomy", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "showroom-derivative-taxonomy-"));
  const inputPath = path.join(directory, "input.glb");
  const outputPath = path.join(directory, "output.glb");
  try {
    const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS);
    const document = new Document();
    document.createScene("empty");
    await io.write(inputPath, document);
    await assert.rejects(() => runDerivativeTransformSubprocess({
      inputPath,
      outputPath,
      tier: "UNKNOWN",
      timeoutMs: 20_000,
      maxOldSpaceMb: 256,
    }), (error) => error.code === "INVALID_DERIVATIVE_TIER");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("derivative subprocess decodes Draco and Meshopt source GLBs", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "showroom-derivative-compressed-"));
  try {
    await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
      "draco3d.decoder": await draco3d.createDecoderModule(),
      "draco3d.encoder": await draco3d.createEncoderModule(),
      "meshopt.decoder": MeshoptDecoder,
      "meshopt.encoder": MeshoptEncoder,
    });
    for (const compression of ["draco", "meshopt"]) {
      const inputPath = path.join(directory, `${compression}.glb`);
      const outputPath = path.join(directory, `${compression}-output.glb`);
      const document = createIndexedTriangleDocument();
      await document.transform(compression === "draco" ? draco() : meshopt({ encoder: MeshoptEncoder }));
      await io.write(inputPath, document);
      const result = await runDerivativeTransformSubprocess({
        inputPath,
        outputPath,
        tier: "CONSTRAINED",
        timeoutMs: 20_000,
        maxOldSpaceMb: 256,
      });
      assert.equal(result.after.triangles, 1, compression);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

function createIndexedTriangleDocument() {
  const document = new Document();
  const buffer = document.createBuffer();
  const positions = document.createAccessor("positions")
    .setType("VEC3")
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
    .setBuffer(buffer);
  const indices = document.createAccessor("indices")
    .setType("SCALAR")
    .setArray(new Uint16Array([0, 1, 2]))
    .setBuffer(buffer);
  const primitive = document.createPrimitive().setAttribute("POSITION", positions).setIndices(indices);
  const mesh = document.createMesh("Mesh").addPrimitive(primitive);
  document.createScene("Scene").addChild(document.createNode("Root").setMesh(mesh));
  return document;
}
