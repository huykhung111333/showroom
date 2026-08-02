import assert from "node:assert/strict";
import { test } from "node:test";
import { Document } from "@gltf-transform/core";
import {
  KHRMaterialsEmissiveStrength,
  KHRMaterialsIOR,
  KHRMaterialsTransmission,
} from "@gltf-transform/extensions";
import {
  assertAuthoredRoomDocument,
  imagePixelDigest,
  inspectAuthoredRoomDocument,
  packOcclusionIntoOrm,
} from "../src/lib/roomAssetAuthoring.js";
import sharp from "sharp";

test("authored room inspection requires AO, physical glass, and emissive fixtures", () => {
  const document = new Document();
  const root = document.getRoot();
  const buffer = document.createBuffer();
  const ormTexture = document
    .createTexture("studio_2_orm")
    .setImage(new Uint8Array([0]))
    .setMimeType("image/png");

  const architecture = document
    .createMaterial("studio_2_architecture_pbr")
    .setMetallicFactor(0.15)
    .setRoughnessFactor(0.8)
    .setOcclusionTexture(ormTexture);
  architecture.getOcclusionTextureInfo().setTexCoord(1);

  const glass = document
    .createMaterial("studio_2_window_glass")
    .setMetallicFactor(0)
    .setRoughnessFactor(0.08);
  glass.setExtension(
    "KHR_materials_transmission",
    document
      .createExtension(KHRMaterialsTransmission)
      .createTransmission()
      .setTransmissionFactor(0.92),
  );
  glass.setExtension(
    "KHR_materials_ior",
    document.createExtension(KHRMaterialsIOR).createIOR().setIOR(1.5),
  );

  const emissive = document
    .createMaterial("studio_2_ceiling_emissive")
    .setEmissiveFactor([1, 0.45, 0.12]);
  emissive.setExtension(
    "KHR_materials_emissive_strength",
    document
      .createExtension(KHRMaterialsEmissiveStrength)
      .createEmissiveStrength()
      .setEmissiveStrength(4),
  );

  // Keep the synthetic texture attached to a serializable graph.
  document
    .createAccessor()
    .setType("SCALAR")
    .setArray(new Uint16Array([0, 1, 2]))
    .setBuffer(buffer);

  const report = inspectAuthoredRoomDocument(document);
  assert.deepEqual(report, {
    materialCount: 3,
    hasOcclusion: true,
    occlusionTexCoord: 1,
    glass: {
      ior: 1.5,
      metallicFactor: 0,
      roughnessFactor: 0.08,
      transmissionFactor: 0.92,
    },
    emissive: {
      factor: [1, 0.45, 0.12],
      strength: 4,
    },
  });
  assert.doesNotThrow(() => assertAuthoredRoomDocument(document));
});

test("legacy room material fails the authored-room contract", () => {
  const document = new Document();
  document
    .createMaterial("studio_2_MAT_MR")
    .setMetallicFactor(1)
    .setRoughnessFactor(1);

  assert.throws(
    () => assertAuthoredRoomDocument(document),
    /occlusion texture|physical glass|emissive fixture/,
  );
});

test("AO packing replaces only the ORM red channel", async () => {
  const orm = await sharp(
    Buffer.from([
      1, 20, 30, 255,
      2, 40, 50, 255,
    ]),
    { raw: { width: 2, height: 1, channels: 4 } },
  ).png().toBuffer();
  const ao = await sharp(
    Buffer.from([200, 100]),
    { raw: { width: 2, height: 1, channels: 1 } },
  ).png().toBuffer();

  const packed = await packOcclusionIntoOrm(orm, ao);
  const { data, info } = await sharp(packed).raw().toBuffer({ resolveWithObject: true });

  assert.equal(info.channels, 4);
  assert.deepEqual([...data], [
    200, 20, 30, 255,
    100, 40, 50, 255,
  ]);
});

test("pixel digest is stable across lossless PNG re-encoding", async () => {
  const pixels = Buffer.from([
    15, 25, 35, 255,
    45, 55, 65, 128,
  ]);
  const first = await sharp(pixels, { raw: { width: 2, height: 1, channels: 4 } })
    .png({ compressionLevel: 0 })
    .toBuffer();
  const second = await sharp(pixels, { raw: { width: 2, height: 1, channels: 4 } })
    .png({ compressionLevel: 9 })
    .toBuffer();

  assert.equal(await imagePixelDigest(first), await imagePixelDigest(second));
});
