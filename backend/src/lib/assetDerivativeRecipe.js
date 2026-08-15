import { NodeIO, PropertyType } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { dedup, prune, quantize, textureCompress, weld } from "@gltf-transform/functions";
import draco3d from "draco3dgltf";
import { open } from "node:fs/promises";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

export const DERIVATIVE_RECIPES = Object.freeze({
  BALANCED: Object.freeze({ recipeVersion: 1, maxTextureDimension: 2048 }),
  CONSTRAINED: Object.freeze({ recipeVersion: 1, maxTextureDimension: 1024 }),
});

export async function transformGlbDerivativeFile(inputPath, outputPath, tier) {
  const recipe = DERIVATIVE_RECIPES[tier];
  if (!recipe) throw derivativeRecipeError("INVALID_DERIVATIVE_TIER", "Unknown derivative quality tier");
  const declaredExtensions = await readGlbExtensionDeclarations(inputPath);
  assertSupportedSourceExtensions(declaredExtensions);
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      "draco3d.decoder": await draco3d.createDecoderModule(),
      "draco3d.encoder": await draco3d.createEncoderModule(),
      "meshopt.decoder": MeshoptDecoder,
      "meshopt.encoder": MeshoptEncoder,
    });
  const document = await io.read(inputPath);
  const structuralSignature = captureGltfStructuralSignature(document);
  const before = summarizeDerivativeDocument(document);
  await optimizeDerivativeDocument(document, recipe);
  const afterSignature = captureGltfStructuralSignature(document);
  if (JSON.stringify(afterSignature) !== JSON.stringify(structuralSignature)) {
    throw derivativeRecipeError(
      "DERIVATIVE_STRUCTURAL_IDENTITY_CHANGED",
      "Derivative recipe changed the model structural identity",
    );
  }
  const after = summarizeDerivativeDocument(document);
  await io.write(outputPath, document);
  return { recipe, before, after, structuralSignature };
}

export async function optimizeDerivativeDocument(document, { maxTextureDimension }) {
  const maximum = Number(maxTextureDimension);
  if (!Number.isInteger(maximum) || maximum < 64 || maximum > 4096) {
    throw derivativeRecipeError("INVALID_TEXTURE_BUDGET", "Invalid derivative texture budget");
  }
  await document.transform(
    textureCompress({
      encoder: sharp,
      resize: [maximum, maximum],
      effort: 80,
      limitInputPixels: true,
    }),
    // Material and mesh names are runtime identity in this application.
    // Restrict deduplication to accessors so equal-looking named resources
    // are never merged behind the structural signature.
    dedup({ propertyTypes: [PropertyType.ACCESSOR] }),
    weld(),
    quantize(),
  );
  // glTF Transform's generic prune pass cannot prove that a non-default UV
  // set referenced through KHR_texture_transform remains live. Keeping a few
  // unused accessors is preferable to publishing a derivative whose texture
  // transform points to an attribute it has removed.
  if (!hasNonDefaultTextureTransform(document)) await document.transform(prune());
  return document;
}

function hasNonDefaultTextureTransform(document) {
  const slots = [
    "getBaseColorTextureInfo",
    "getEmissiveTextureInfo",
    "getNormalTextureInfo",
    "getOcclusionTextureInfo",
    "getMetallicRoughnessTextureInfo",
  ];
  return document.getRoot().listMaterials().some((material) => slots.some((getter) => {
    const info = material[getter]?.();
    const transform = info?.listExtensions?.().find(
      (extension) => extensionName(extension) === "KHR_texture_transform",
    );
    return Number(transform?.getTexCoord?.() ?? info?.getTexCoord?.() ?? 0) !== 0;
  }));
}

export function assertSupportedSourceExtensions(extensionNames) {
  const supported = new Set(ALL_EXTENSIONS.map((extension) => extension.EXTENSION_NAME));
  const unsupported = [...new Set(extensionNames ?? [])].filter((name) => !supported.has(name));
  if (unsupported.length > 0) {
    throw derivativeRecipeError(
      "DERIVATIVE_UNSUPPORTED_EXTENSION",
      `Derivative source uses unsupported glTF extensions: ${unsupported.sort().join(", ")}`,
    );
  }
}

export async function readGlbExtensionDeclarations(filePath, maxJsonBytes = 32 * 1024 * 1024) {
  const handle = await open(filePath, "r");
  try {
    const header = Buffer.alloc(20);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    if (bytesRead !== header.length || header.readUInt32LE(0) !== 0x46546c67 || header.readUInt32LE(16) !== 0x4e4f534a) {
      throw derivativeRecipeError("DERIVATIVE_INVALID_GLB", "Derivative source is not a valid GLB container");
    }
    const jsonLength = header.readUInt32LE(12);
    if (jsonLength < 2 || jsonLength > maxJsonBytes) {
      throw derivativeRecipeError("DERIVATIVE_GLB_JSON_LIMIT", "Derivative source GLB JSON exceeds its limit");
    }
    const jsonChunk = Buffer.alloc(jsonLength);
    const jsonRead = await handle.read(jsonChunk, 0, jsonLength, 20);
    if (jsonRead.bytesRead !== jsonLength) {
      throw derivativeRecipeError("DERIVATIVE_INVALID_GLB", "Derivative source GLB JSON is truncated");
    }
    let json;
    try {
      json = JSON.parse(jsonChunk.toString("utf8").trimEnd());
    } catch {
      throw derivativeRecipeError("DERIVATIVE_INVALID_GLB", "Derivative source GLB JSON is invalid");
    }
    return [...(Array.isArray(json.extensionsUsed) ? json.extensionsUsed : []),
      ...(Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [])];
  } finally {
    await handle.close();
  }
}

export function summarizeDerivativeDocument(document) {
  const root = document.getRoot();
  const primitives = root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
  const textures = root.listTextures();
  const sizes = textures.map((texture) => texture.getSize()).filter(Boolean);
  return {
    meshes: root.listMeshes().length,
    primitives: primitives.length,
    triangles: primitives.reduce((sum, primitive) => {
      const count = primitive.getIndices()?.getCount()
        ?? primitive.getAttribute("POSITION")?.getCount()
        ?? 0;
      return sum + Math.floor(count / 3);
    }, 0),
    materials: root.listMaterials().length,
    textures: textures.length,
    totalTexturePixels: sizes.reduce((sum, [width, height]) => sum + width * height, 0),
    maxTextureDimension: sizes.reduce((max, [width, height]) => Math.max(max, width, height), 0),
    animations: root.listAnimations().length,
  };
}

export function captureGltfStructuralSignature(document) {
  const root = document.getRoot();
  const nodes = root.listNodes();
  const meshes = root.listMeshes();
  const materials = root.listMaterials();
  const skins = root.listSkins();
  const nodeIndex = new Map(nodes.map((node, index) => [node, index]));
  const meshIndex = new Map(meshes.map((mesh, index) => [mesh, index]));
  const materialIndex = new Map(materials.map((material, index) => [material, index]));
  const skinIndex = new Map(skins.map((skin, index) => [skin, index]));
  const variantsExtension = root.listExtensionsUsed().find(
    (extension) => extensionName(extension) === "KHR_materials_variants",
  );
  const variantIndex = new Map((variantsExtension?.listVariants?.() ?? []).map((variant, index) => [variant, index]));
  const extensionContext = { materialIndex, variantIndex };

  return {
    // KHR_mesh_quantization is introduced by the V1 recipe itself. Other
    // source extensions are part of the compatibility identity and must stay.
    extensionsUsed: root.listExtensionsUsed().map(extensionName).filter(isSourceSemanticExtension).sort(),
    extensionsRequired: root.listExtensionsRequired().map(extensionName).filter(isSourceSemanticExtension).sort(),
    scenes: root.listScenes().map((scene) => ({
      name: scene.getName(),
      roots: scene.listChildren().map((node) => nodeIndex.get(node)),
      extensions: propertyExtensions(scene, extensionContext),
    })),
    nodes: nodes.map((node) => ({
      name: node.getName(),
      parent: node.getParentNode() ? nodeIndex.get(node.getParentNode()) : null,
      children: node.listChildren().map((child) => nodeIndex.get(child)),
      mesh: node.getMesh() ? meshIndex.get(node.getMesh()) : null,
      skin: node.getSkin() ? skinIndex.get(node.getSkin()) : null,
      weights: Array.from(node.getWeights()),
      extensions: propertyExtensions(node, extensionContext),
    })),
    meshes: meshes.map((mesh) => ({
      name: mesh.getName(),
      weights: Array.from(mesh.getWeights()),
      extensions: propertyExtensions(mesh, extensionContext),
      primitives: mesh.listPrimitives().map((primitive) => ({
        material: primitive.getMaterial() ? materialIndex.get(primitive.getMaterial()) : null,
        mode: primitive.getMode(),
        attributes: primitive.listSemantics().slice().sort(),
        targets: primitive.listTargets().map((target) => target.listSemantics().slice().sort()),
        extensions: propertyExtensions(primitive, extensionContext),
      })),
    })),
    materials: materials.map((material) => ({
      name: material.getName(),
      alphaMode: material.getAlphaMode(),
      alphaCutoff: material.getAlphaCutoff(),
      doubleSided: material.getDoubleSided(),
      textureSlots: materialTextureSlots(material),
      extensions: propertyExtensions(material, extensionContext),
    })),
    skins: skins.map((skin) => ({
      name: skin.getName(),
      joints: skin.listJoints().map((joint) => nodeIndex.get(joint)),
      skeleton: skin.getSkeleton() ? nodeIndex.get(skin.getSkeleton()) : null,
      inverseBindMatrices: Boolean(skin.getInverseBindMatrices()),
      extensions: propertyExtensions(skin, extensionContext),
    })),
    animations: root.listAnimations().map((animation) => ({
      name: animation.getName(),
      channels: animation.listChannels().map((channel) => ({
        node: channel.getTargetNode() ? nodeIndex.get(channel.getTargetNode()) : null,
        path: channel.getTargetPath(),
        extensions: propertyExtensions(channel, extensionContext),
      })),
      extensions: propertyExtensions(animation, extensionContext),
    })),
  };
}

function materialTextureSlots(material) {
  return [
    ["baseColor", "getBaseColorTexture", "getBaseColorTextureInfo", "srgb"],
    ["emissive", "getEmissiveTexture", "getEmissiveTextureInfo", "srgb"],
    ["normal", "getNormalTexture", "getNormalTextureInfo", "linear"],
    ["occlusion", "getOcclusionTexture", "getOcclusionTextureInfo", "linear"],
    ["metallicRoughness", "getMetallicRoughnessTexture", "getMetallicRoughnessTextureInfo", "linear"],
  ].map(([slot, textureGetter, infoGetter, colorSpace]) => {
    const texture = material[textureGetter]?.();
    const info = material[infoGetter]?.();
    return {
      slot,
      present: Boolean(texture),
      colorSpace,
      ...(texture ? { textureName: texture.getName() } : {}),
      ...(info ? {
        texCoord: info.getTexCoord(),
        sampler: {
          magFilter: info.getMagFilter(),
          minFilter: info.getMinFilter(),
          wrapS: info.getWrapS(),
          wrapT: info.getWrapT(),
        },
        extensions: propertyExtensions(info),
      } : {}),
    };
  });
}

function propertyExtensions(property, context = {}) {
  return (property?.listExtensions?.() ?? []).map((extension) => {
    const signature = { name: extensionName(extension) };
    for (const [key, getter] of [
      ["offset", "getOffset"],
      ["rotation", "getRotation"],
      ["scale", "getScale"],
      ["texCoord", "getTexCoord"],
    ]) {
      if (typeof extension?.[getter] !== "function") continue;
      const value = extension[getter]();
      signature[key] = ArrayBuffer.isView(value) || Array.isArray(value) ? Array.from(value) : value;
    }
    if (extensionName(extension) === "KHR_materials_variants" && typeof extension?.listMappings === "function") {
      signature.mappings = extension.listMappings().map((mapping) => ({
        material: context.materialIndex?.get(mapping.getMaterial?.()) ?? null,
        variants: mapping.listVariants?.().map((variant) => context.variantIndex?.get(variant) ?? null) ?? [],
      }));
    }
    return signature;
  }).sort((left, right) => left.name.localeCompare(right.name));
}

function extensionName(extension) {
  return String(extension?.extensionName ?? extension?.constructor?.EXTENSION_NAME ?? extension?.constructor?.name ?? "unknown");
}

function isSourceSemanticExtension(name) {
  return name !== "KHR_mesh_quantization";
}

function derivativeRecipeError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}
