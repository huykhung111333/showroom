import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { Document, NodeIO } from "@gltf-transform/core";
import { KHRONOS_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, quantize, weld } from "@gltf-transform/functions";
import { getPixels } from "ndarray-pixels";
import sharp from "sharp";

const require = createRequire(import.meta.url);

test("GLTF image processing resolves only the patched sharp line", async () => {
  const ndarrayRequire = createRequire(require.resolve("ndarray-pixels"));
  const { version } = await readPackageManifest(
    ndarrayRequire.resolve("sharp"),
    "sharp",
  );

  assert.ok(
    isAtLeast(version, [0, 35, 0]),
    `ndarray-pixels resolved vulnerable sharp ${version}`,
  );
});

for (const texture of [
  { mimeType: "image/png", format: "png" },
  { mimeType: "image/jpeg", format: "jpeg" },
]) {
  test(`GLTF optimization preserves the ${texture.format.toUpperCase()} texture corpus`, async () => {
    const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS);
    const input = await createTexturedTriangle(io, texture);
    const document = await io.readBinary(input);

    await document.transform(dedup(), prune(), weld(), quantize());

    const output = await io.writeBinary(document);
    const verified = await io.readBinary(output);
    const root = verified.getRoot();
    const outputTexture = root.listTextures()[0];
    const pixels = await getPixels(
      outputTexture.getImage(),
      outputTexture.getMimeType(),
    );

    assert.equal(root.listMeshes().length, 1);
    assert.equal(root.listMeshes()[0].listPrimitives().length, 1);
    assert.equal(root.listTextures().length, 1);
    assert.deepEqual(pixels.shape, [2, 2, 4]);
  });
}

async function createTexturedTriangle(io, { mimeType, format }) {
  const document = new Document();
  const buffer = document.createBuffer();
  const positions = document
    .createAccessor("positions")
    .setType("VEC3")
    .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]))
    .setBuffer(buffer);
  const texcoords = document
    .createAccessor("texcoords")
    .setType("VEC2")
    .setArray(new Float32Array([0, 0, 1, 0, 0, 1]))
    .setBuffer(buffer);
  const indices = document
    .createAccessor("indices")
    .setType("SCALAR")
    .setArray(new Uint16Array([0, 1, 2]))
    .setBuffer(buffer);
  const image = await sharp(
    new Uint8Array([
      255, 0, 0, 255,
      0, 255, 0, 255,
      0, 0, 255, 255,
      255, 255, 0, 255,
    ]),
    { raw: { width: 2, height: 2, channels: 4 } },
  )
    .toFormat(format)
    .toBuffer();
  const gltfTexture = document
    .createTexture(textureName(format))
    .setImage(image)
    .setMimeType(mimeType);
  const material = document
    .createMaterial("material")
    .setBaseColorTexture(gltfTexture);
  const primitive = document
    .createPrimitive()
    .setAttribute("POSITION", positions)
    .setAttribute("TEXCOORD_0", texcoords)
    .setIndices(indices)
    .setMaterial(material);
  const mesh = document.createMesh("triangle").addPrimitive(primitive);
  const node = document.createNode("triangle").setMesh(mesh);
  document.createScene("scene").addChild(node);

  return io.writeBinary(document);
}

function textureName(format) {
  return `corpus-${format}`;
}

async function readPackageManifest(entryPath, packageName) {
  let directory = path.dirname(entryPath);
  const root = path.parse(directory).root;
  while (directory !== root) {
    const manifest = await readFile(path.join(directory, "package.json"), "utf8")
      .then(JSON.parse)
      .catch(() => null);
    if (manifest?.name === packageName) return manifest;
    directory = path.dirname(directory);
  }
  throw new Error(`Could not locate ${packageName}/package.json`);
}

function isAtLeast(version, minimum) {
  const parts = version.split(".").map(Number);
  for (let index = 0; index < minimum.length; index += 1) {
    if (parts[index] !== minimum[index]) {
      return parts[index] > minimum[index];
    }
  }
  return true;
}
