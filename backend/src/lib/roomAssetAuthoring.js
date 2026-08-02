import { createHash } from "node:crypto";
import sharp from "sharp";

const ARCHITECTURE_MATERIAL = "studio_2_architecture_pbr";
const GLASS_MATERIAL = "studio_2_window_glass";
const EMISSIVE_MATERIAL = "studio_2_ceiling_emissive";

export function inspectAuthoredRoomDocument(document) {
  const materials = document.getRoot().listMaterials();
  const architecture = materials.find((material) => material.getName() === ARCHITECTURE_MATERIAL);
  const glass = materials.find((material) => material.getName() === GLASS_MATERIAL);
  const emissive = materials.find((material) => material.getName() === EMISSIVE_MATERIAL);
  const transmission = glass?.getExtension("KHR_materials_transmission");
  const ior = glass?.getExtension("KHR_materials_ior");
  const emissiveStrength = emissive?.getExtension("KHR_materials_emissive_strength");

  return {
    materialCount: materials.length,
    hasOcclusion: Boolean(architecture?.getOcclusionTexture()),
    occlusionTexCoord: architecture?.getOcclusionTextureInfo()?.getTexCoord() ?? null,
    glass: glass
      ? {
          ior: ior?.getIOR() ?? null,
          metallicFactor: glass.getMetallicFactor(),
          roughnessFactor: glass.getRoughnessFactor(),
          transmissionFactor: transmission?.getTransmissionFactor() ?? 0,
        }
      : null,
    emissive: emissive
      ? {
          factor: emissive.getEmissiveFactor(),
          strength: emissiveStrength?.getEmissiveStrength() ?? 1,
        }
      : null,
  };
}

export function assertAuthoredRoomDocument(document) {
  const report = inspectAuthoredRoomDocument(document);
  const failures = [];

  if (!report.hasOcclusion || report.occlusionTexCoord !== 1) {
    failures.push("architecture needs an occlusion texture on dedicated UV1");
  }
  if (
    !report.glass
    || report.glass.transmissionFactor < 0.5
    || report.glass.ior == null
    || report.glass.metallicFactor !== 0
  ) {
    failures.push("physical glass material is missing or invalid");
  }
  if (
    !report.emissive
    || report.emissive.strength <= 1
    || report.emissive.factor.every((channel) => channel <= 0)
  ) {
    failures.push("emissive fixture material is missing or invalid");
  }

  if (failures.length > 0) {
    throw new Error(`Authored room validation failed: ${failures.join("; ")}`);
  }

  return report;
}

export async function packOcclusionIntoOrm(ormImage, aoImage) {
  const { data: orm, info } = await sharp(ormImage)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ao = await sharp(aoImage)
    .resize(info.width, info.height, { fit: "fill" })
    .greyscale()
    .raw()
    .toBuffer();

  for (let pixel = 0; pixel < info.width * info.height; pixel += 1) {
    orm[pixel * 4] = ao[pixel];
  }

  return sharp(orm, {
    raw: { width: info.width, height: info.height, channels: 4 },
  }).png().toBuffer();
}

export async function imagePixelDigest(image) {
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return createHash("sha256")
    .update(`${info.width}x${info.height}x${info.channels}:`)
    .update(data)
    .digest("hex");
}

export const ROOM_AUTHORING_MATERIAL_NAMES = Object.freeze({
  architecture: ARCHITECTURE_MATERIAL,
  emissive: EMISSIVE_MATERIAL,
  glass: GLASS_MATERIAL,
});
