import assert from "node:assert/strict";
import { Document } from "@gltf-transform/core";
import { KHRMaterialsVariants, KHRTextureTransform } from "@gltf-transform/extensions";
import sharp from "sharp";
import { test } from "node:test";
import {
  assertSupportedSourceExtensions,
  captureGltfStructuralSignature,
  optimizeDerivativeDocument,
  summarizeDerivativeDocument,
} from "../src/lib/assetDerivativeRecipe.js";

test("V1 derivative recipe resizes textures without changing material/node/primitive identity", async () => {
  const document = await createTexturedDocument(128);
  const beforeSignature = captureGltfStructuralSignature(document);
  const before = summarizeDerivativeDocument(document);

  await optimizeDerivativeDocument(document, { maxTextureDimension: 64 });

  const afterSignature = captureGltfStructuralSignature(document);
  const after = summarizeDerivativeDocument(document);
  assert.deepEqual(afterSignature, beforeSignature);
  assert.equal(before.maxTextureDimension, 128);
  assert.equal(after.maxTextureDimension, 64);
  assert.equal(after.triangles, before.triangles);
  assert.equal(document.getRoot().listMaterials()[0].getName(), "Chair Fabric");
  assert.equal(document.getRoot().listNodes()[0].getName(), "Chair Root");
});

test("V1 recipe preserves distinct named materials and meshes during deduplication", async () => {
  const document = new Document();
  const buffer = document.createBuffer();
  const positions = document.createAccessor("positions")
    .setType("VEC3")
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
    .setBuffer(buffer);
  const scene = document.createScene("Scene");
  for (const name of ["Fabric Day", "Fabric Night"]) {
    const material = document.createMaterial(name).setBaseColorFactor([1, 1, 1, 1]);
    const primitive = document.createPrimitive().setAttribute("POSITION", positions).setMaterial(material);
    const mesh = document.createMesh(`${name} Mesh`).addPrimitive(primitive);
    scene.addChild(document.createNode(`${name} Node`).setMesh(mesh));
  }
  const before = captureGltfStructuralSignature(document);
  await optimizeDerivativeDocument(document, { maxTextureDimension: 64 });
  assert.deepEqual(captureGltfStructuralSignature(document), before);
  assert.deepEqual(document.getRoot().listMaterials().map((material) => material.getName()), ["Fabric Day", "Fabric Night"]);
});

test("unknown glTF extensions fail closed instead of being dropped silently", () => {
  assert.doesNotThrow(() => assertSupportedSourceExtensions(["KHR_texture_transform", "EXT_meshopt_compression"]));
  assert.throws(
    () => assertSupportedSourceExtensions(["VENDOR_runtime_semantics"]),
    (error) => error.code === "DERIVATIVE_UNSUPPORTED_EXTENSION",
  );
});

test("structural signature retains KHR material-variant mappings by material and variant identity", async () => {
  const document = new Document();
  const buffer = document.createBuffer();
  const positions = document.createAccessor("positions")
    .setType("VEC3")
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
    .setBuffer(buffer);
  const defaultMaterial = document.createMaterial("Default finish");
  const alternateMaterial = document.createMaterial("Alternate finish");
  const primitive = document.createPrimitive().setAttribute("POSITION", positions).setMaterial(defaultMaterial);
  const variants = document.createExtension(KHRMaterialsVariants);
  const alternate = variants.createVariant("alternate");
  primitive.setExtension("KHR_materials_variants", variants.createMappingList().addMapping(
    variants.createMapping().setMaterial(alternateMaterial).addVariant(alternate),
  ));
  document.createScene("Scene").addChild(document.createNode("Variant node").setMesh(
    document.createMesh("Variant mesh").addPrimitive(primitive),
  ));

  const before = captureGltfStructuralSignature(document);
  await optimizeDerivativeDocument(document, { maxTextureDimension: 64 });
  assert.deepEqual(captureGltfStructuralSignature(document), before);
});

test("structural signature preserves texture UV transform and sampler intent", async () => {
  const document = await createTexturedDocument(128);
  const buffer = document.getRoot().listBuffers()[0];
  const uv1 = document.createAccessor("texcoords-1")
    .setType("VEC2")
    .setArray(new Float32Array([0, 0, 1, 0, 0, 1]))
    .setBuffer(buffer);
  document.getRoot().listMeshes()[0].listPrimitives()[0].setAttribute("TEXCOORD_1", uv1);
  const transformExtension = document.createExtension(KHRTextureTransform);
  const transform = transformExtension.createTransform()
    .setOffset([0.2, 0.1])
    .setRotation(0.35)
    .setScale([0.8, 0.7])
    .setTexCoord(1);
  const textureInfo = document.getRoot().listMaterials()[0].getBaseColorTextureInfo();
  textureInfo.setTexCoord(1).setWrapS(33071).setWrapT(10497);
  textureInfo.setExtension("KHR_texture_transform", transform);
  const before = captureGltfStructuralSignature(document);
  await optimizeDerivativeDocument(document, { maxTextureDimension: 64 });
  assert.deepEqual(captureGltfStructuralSignature(document), before);
});

test("structural signature preserves alpha, skin, morph target, and animation-channel targets", async () => {
  const document = await createTexturedDocument(128);
  const root = document.getRoot();
  const buffer = root.listBuffers()[0];
  const primitive = root.listMeshes()[0].listPrimitives()[0];
  const material = root.listMaterials()[0]
    .setAlphaMode("MASK")
    .setAlphaCutoff(0.3)
    .setNormalTexture(root.listTextures()[0]);
  primitive.setMaterial(material);
  const morphPositions = document.createAccessor("morph-position")
    .setType("VEC3")
    .setArray(new Float32Array([0, 0, 0.1, 0, 0, 0.1, 0, 0, 0.1]))
    .setBuffer(buffer);
  primitive.addTarget(document.createPrimitiveTarget("shape").setAttribute("POSITION", morphPositions));
  const joint = document.createNode("Joint");
  const skinnedNode = root.listNodes()[0];
  const inverseBind = document.createAccessor("inverse-bind")
    .setType("MAT4")
    .setArray(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]))
    .setBuffer(buffer);
  const skin = document.createSkin("Skin").addJoint(joint).setSkeleton(joint).setInverseBindMatrices(inverseBind);
  skinnedNode.setSkin(skin);
  root.listScenes()[0].addChild(joint);
  const times = document.createAccessor("animation-times")
    .setType("SCALAR")
    .setArray(new Float32Array([0, 1]))
    .setBuffer(buffer);
  const values = document.createAccessor("animation-translation")
    .setType("VEC3")
    .setArray(new Float32Array([0, 0, 0, 0, 1, 0]))
    .setBuffer(buffer);
  const sampler = document.createAnimationSampler().setInput(times).setOutput(values);
  const channel = document.createAnimationChannel().setTargetNode(skinnedNode).setTargetPath("translation").setSampler(sampler);
  document.createAnimation("Move").addSampler(sampler).addChannel(channel);

  const before = captureGltfStructuralSignature(document);
  await optimizeDerivativeDocument(document, { maxTextureDimension: 64 });
  assert.deepEqual(captureGltfStructuralSignature(document), before);
});

async function createTexturedDocument(size) {
  const document = new Document();
  const buffer = document.createBuffer();
  const positions = document.createAccessor("positions")
    .setType("VEC3")
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
    .setBuffer(buffer);
  const texcoords = document.createAccessor("texcoords")
    .setType("VEC2")
    .setArray(new Float32Array([0, 0, 1, 0, 0, 1]))
    .setBuffer(buffer);
  const indices = document.createAccessor("indices")
    .setType("SCALAR")
    .setArray(new Uint16Array([0, 1, 2]))
    .setBuffer(buffer);
  const pixels = Buffer.alloc(size * size * 4);
  for (let index = 0; index < size * size; index += 1) {
    pixels[index * 4] = index % 251;
    pixels[index * 4 + 1] = Math.floor(index / size) % 241;
    pixels[index * 4 + 2] = (index * 7) % 239;
    pixels[index * 4 + 3] = 255;
  }
  const image = await sharp(pixels, {
    raw: { width: size, height: size, channels: 4 },
  }).png().toBuffer();
  const texture = document.createTexture("Chair Base Color")
    .setImage(image)
    .setMimeType("image/png");
  const material = document.createMaterial("Chair Fabric").setBaseColorTexture(texture);
  const primitive = document.createPrimitive()
    .setAttribute("POSITION", positions)
    .setAttribute("TEXCOORD_0", texcoords)
    .setIndices(indices)
    .setMaterial(material);
  const mesh = document.createMesh("Chair Mesh").addPrimitive(primitive);
  const node = document.createNode("Chair Root").setMesh(mesh);
  document.createScene("Main Scene").addChild(node);
  return document;
}
