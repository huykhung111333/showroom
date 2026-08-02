#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { NodeIO } from "@gltf-transform/core";
import {
  ALL_EXTENSIONS,
  KHRMaterialsEmissiveStrength,
  KHRMaterialsIOR,
  KHRMaterialsTransmission,
} from "@gltf-transform/extensions";
import {
  assertAuthoredRoomDocument,
  imagePixelDigest,
  ROOM_AUTHORING_MATERIAL_NAMES,
} from "../src/lib/roomAssetAuthoring.js";

const args = parseArgs(process.argv.slice(2));
const inputPath = path.resolve(args.input);
const outputPath = path.resolve(args.output);
const reportPath = path.resolve(args.report ?? `${outputPath}.authoring.json`);
const blenderPath = path.resolve(args.blender);

if (!existsSync(inputPath)) throw new Error(`Input GLB not found: ${inputPath}`);
if (!existsSync(blenderPath)) throw new Error(`Blender executable not found: ${blenderPath}`);
if (inputPath === outputPath) throw new Error("Output must use a new path; the source asset cannot be overwritten");
if (path.extname(inputPath).toLowerCase() !== ".glb" || path.extname(outputPath).toLowerCase() !== ".glb") {
  throw new Error("Input and output must be .glb files");
}

await mkdir(path.dirname(outputPath), { recursive: true });
await mkdir(path.dirname(reportPath), { recursive: true });
const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "showroom-room-authoring-"));
const intermediatePath = path.join(temporaryDirectory, "intermediate.glb");
const aoPath = path.join(temporaryDirectory, "ao.png");

try {
  const blender = spawnSync(
    blenderPath,
    [
      "--background",
      "--factory-startup",
      "--python",
      path.resolve("scripts/reauthorRoomAsset.blender.py"),
      "--",
      "--input",
      inputPath,
      "--output",
      intermediatePath,
      "--ao",
      aoPath,
      "--ao-size",
      String(args.aoSize),
    ],
    {
      cwd: path.resolve("."),
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true,
    },
  );
  if (blender.status !== 0) {
    throw new Error(`Blender authoring failed:\n${blender.stdout}\n${blender.stderr}`);
  }

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const document = await io.read(intermediatePath);
  const materials = document.getRoot().listMaterials();
  const architecture = requireMaterial(materials, ROOM_AUTHORING_MATERIAL_NAMES.architecture);
  const glass = requireMaterial(materials, ROOM_AUTHORING_MATERIAL_NAMES.glass);
  const emissive = requireMaterial(materials, ROOM_AUTHORING_MATERIAL_NAMES.emissive);
  const sourceOrm = architecture.getMetallicRoughnessTexture();
  if (!sourceOrm?.getImage()) throw new Error("Architecture material has no metallic-roughness texture");
  if (!architecture.getOcclusionTexture()?.getImage()) {
    throw new Error("Blender did not export the baked AO texture");
  }

  architecture
    .setMetallicFactor(0.15)
    .setRoughnessFactor(0.8)
    .setOcclusionStrength(1)
    .setDoubleSided(false);
  architecture.getOcclusionTextureInfo().setTexCoord(1);

  const transmissionExtension = extension(document, KHRMaterialsTransmission);
  const iorExtension = extension(document, KHRMaterialsIOR);
  glass
    .setAlphaMode("OPAQUE")
    .setBaseColorFactor([0.92, 0.97, 1, 1])
    .setMetallicFactor(0)
    .setRoughnessFactor(0.08)
    .setMetallicRoughnessTexture(null)
    .setDoubleSided(true)
    .setExtension(
      "KHR_materials_transmission",
      glass.getExtension("KHR_materials_transmission")
        ?? transmissionExtension.createTransmission().setTransmissionFactor(0.92),
    )
    .setExtension(
      "KHR_materials_ior",
      glass.getExtension("KHR_materials_ior") ?? iorExtension.createIOR().setIOR(1.5),
    );
  glass.getExtension("KHR_materials_transmission").setTransmissionFactor(0.92);
  glass.getExtension("KHR_materials_ior").setIOR(1.5);

  const emissiveStrengthExtension = extension(document, KHRMaterialsEmissiveStrength);
  emissive
    .setEmissiveFactor([1, 0.45, 0.12])
    .setExtension(
      "KHR_materials_emissive_strength",
      emissive.getExtension("KHR_materials_emissive_strength")
        ?? emissiveStrengthExtension.createEmissiveStrength().setEmissiveStrength(4),
    );
  emissive.getExtension("KHR_materials_emissive_strength").setEmissiveStrength(4);

  await io.write(outputPath, document);
  const verified = await io.read(outputPath);
  const materialReport = assertAuthoredRoomDocument(verified);
  const sourceDocument = await io.read(inputPath);
  await assertSourceTexturePixelsPreserved(sourceDocument, verified);
  const sourceComplexity = await inspectComplexity(io, inputPath);
  const outputComplexity = inspectDocumentComplexity(verified);
  const [sourceFile, outputFile] = await Promise.all([stat(inputPath), stat(outputPath)]);
  const outputBytes = await readFile(outputPath);
  const report = {
    source: { path: inputPath, bytes: sourceFile.size, ...sourceComplexity },
    output: {
      path: outputPath,
      bytes: outputFile.size,
      sha256: createHash("sha256").update(outputBytes).digest("hex"),
      ...outputComplexity,
    },
    materials: materialReport,
    authoring: {
      aoSize: args.aoSize,
      blender: blenderPath,
      sourcePreserved: inputPath !== outputPath,
      sourceTexturePixelsPreserved: true,
    },
  };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(report, null, 2));
} finally {
  // This path is created by mkdtemp above and never accepts caller input.
  await rm(temporaryDirectory, { recursive: true, force: true });
}

function parseArgs(values) {
  const parsed = {};
  for (let index = 0; index < values.length; index += 2) {
    const key = values[index]?.replace(/^--/, "");
    parsed[key] = values[index + 1];
  }
  if (!parsed.input || !parsed.output || !parsed.blender) {
    throw new Error("Usage: reauthorRoomAsset --input source.glb --output derived.glb --blender blender.exe [--ao-size 2048] [--report report.json]");
  }
  const aoSize = Number(parsed["ao-size"] ?? 2048);
  if (![1024, 2048, 4096].includes(aoSize)) throw new Error("AO size must be 1024, 2048, or 4096");
  return { ...parsed, aoSize };
}

function requireMaterial(materials, name) {
  const material = materials.find((candidate) => candidate.getName() === name);
  if (!material) throw new Error(`Authored material missing: ${name}`);
  return material;
}

function extension(document, ExtensionClass) {
  return document.getRoot().listExtensionsUsed()
    .find((candidate) => candidate.extensionName === ExtensionClass.EXTENSION_NAME)
    ?? document.createExtension(ExtensionClass);
}

async function inspectComplexity(io, filePath) {
  return inspectDocumentComplexity(await io.read(filePath));
}

function inspectDocumentComplexity(document) {
  let primitives = 0;
  let triangles = 0;
  let vertices = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      primitives += 1;
      vertices += primitive.getAttribute("POSITION")?.getCount() ?? 0;
      triangles += (primitive.getIndices()?.getCount() ?? 0) / 3;
    }
  }
  return {
    materials: document.getRoot().listMaterials().length,
    primitives,
    triangles,
    vertices,
  };
}

async function assertSourceTexturePixelsPreserved(sourceDocument, outputDocument) {
  const sourceMaterial = sourceDocument.getRoot().listMaterials()
    .find((material) => material.getAlphaMode() === "OPAQUE");
  if (!sourceMaterial) throw new Error("Source asset has no opaque architecture material");
  const outputMaterial = requireMaterial(
    outputDocument.getRoot().listMaterials(),
    ROOM_AUTHORING_MATERIAL_NAMES.architecture,
  );
  const texturePairs = [
    ["base-color", sourceMaterial.getBaseColorTexture(), outputMaterial.getBaseColorTexture()],
    ["normal", sourceMaterial.getNormalTexture(), outputMaterial.getNormalTexture()],
    [
      "metallic-roughness",
      sourceMaterial.getMetallicRoughnessTexture(),
      outputMaterial.getMetallicRoughnessTexture(),
    ],
  ];

  for (const [label, sourceTexture, outputTexture] of texturePairs) {
    const sourceImage = sourceTexture?.getImage();
    const outputImage = outputTexture?.getImage();
    if (!sourceImage || !outputImage) {
      throw new Error(`Cannot verify preserved ${label} texture`);
    }
    if (await imagePixelDigest(sourceImage) !== await imagePixelDigest(outputImage)) {
      throw new Error(`Blender changed source ${label} texture pixels during authoring`);
    }
  }
}
