export const MODEL_COMPLEXITY_RECOMMENDED = Object.freeze({
  triangles: 500_000,
  primitives: 64,
  materials: 32,
  totalTexturePixels: 128_000_000,
  maxTextureDimension: 4_096,
});

export const MODEL_COMPLEXITY_HARD = Object.freeze({
  triangles: 2_000_000,
  primitives: 256,
  materials: 128,
  totalTexturePixels: 512_000_000,
  maxTextureDimension: 8_192,
});

export function analyzeGltfDocument(document, imageDimensions = []) {
  const accessors = Array.isArray(document?.accessors) ? document.accessors : [];
  const primitives = (Array.isArray(document?.meshes) ? document.meshes : [])
    .flatMap((mesh) => Array.isArray(mesh?.primitives) ? mesh.primitives : []);
  let vertices = 0;
  let triangles = 0;
  for (const primitive of primitives) {
    const positionCount = Number(accessors[primitive?.attributes?.POSITION]?.count ?? 0);
    const elementCount = Number(accessors[primitive?.indices]?.count ?? positionCount);
    vertices += positionCount;
    const mode = primitive?.mode ?? 4;
    if (mode === 4) triangles += Math.floor(elementCount / 3);
    if (mode === 5 || mode === 6) triangles += Math.max(0, elementCount - 2);
  }
  const knownDimensions = imageDimensions.filter((item) => Number.isFinite(item?.width) && Number.isFinite(item?.height));
  return {
    schemaVersion: 1,
    vertices,
    triangles,
    primitives: primitives.length,
    materials: Array.isArray(document?.materials) ? document.materials.length : 0,
    textures: Array.isArray(document?.textures) ? document.textures.length : 0,
    totalTexturePixels: knownDimensions.reduce((sum, item) => sum + item.width * item.height, 0),
    maxTextureDimension: knownDimensions.reduce((max, item) => Math.max(max, item.width, item.height), 0),
    unknownTextureDimensions: Math.max(0, (document?.images?.length ?? 0) - knownDimensions.length),
    animations: Array.isArray(document?.animations) ? document.animations.length : 0,
    extensions: [...new Set(Array.isArray(document?.extensionsUsed) ? document.extensionsUsed : [])].sort(),
  };
}

export function evaluateModelComplexity(complexity) {
  if (!complexity || complexity.schemaVersion !== 1 || complexity.analysisStatus === "UNAVAILABLE") {
    return { level: "unknown", violations: [] };
  }
  const hard = violations(complexity, MODEL_COMPLEXITY_HARD);
  if (hard.length > 0) return { level: "hard_exceeded", violations: hard };
  const recommended = violations(complexity, MODEL_COMPLEXITY_RECOMMENDED);
  return { level: recommended.length > 0 ? "recommended_exceeded" : "recommended", violations: recommended };
}

export async function inspectModelComplexity(storage, key, extension) {
  const { document, binaryOffset = 0 } = extension === ".glb"
    ? await readGlbDocument(storage, key)
    : await readGltfDocument(storage, key);
  const dimensions = await Promise.all((document.images ?? []).map(async (image) => {
    if (typeof image?.uri === "string" && image.uri.startsWith("data:")) {
      const body = Buffer.from(image.uri.split(",", 2)[1] ?? "", image.uri.includes(";base64,") ? "base64" : "utf8");
      return readImageDimensions(body);
    }
    const view = document.bufferViews?.[image?.bufferView];
    if (!view || !storage.readRange) return null;
    const offset = binaryOffset + Number(view.byteOffset ?? 0);
    const length = Math.min(Number(view.byteLength ?? 0), 65_536);
    if (length <= 0) return null;
    return readImageDimensions(await storage.readRange(key, offset, length));
  }));
  return analyzeGltfDocument(document, dimensions);
}

async function readGlbDocument(storage, key) {
  if (!storage.readRange) throw new Error("Storage provider does not support bounded ranges");
  const header = await storage.readRange(key, 0, 20);
  if (header.length < 20 || header.subarray(0, 4).toString("ascii") !== "glTF") throw new Error("Invalid GLB");
  const jsonLength = header.readUInt32LE(12);
  if (jsonLength <= 0 || jsonLength > 16 * 1024 * 1024) throw new Error("GLB JSON chunk is outside the analysis budget");
  const json = await storage.readRange(key, 20, jsonLength);
  const document = JSON.parse(json.toString("utf8").replace(/\u0000+$/g, "").trim());
  return { document, binaryOffset: 20 + jsonLength + 8 };
}

async function readGltfDocument(storage, key) {
  const object = await storage.readObject(key, { maxBytes: 5 * 1024 * 1024 });
  return { document: JSON.parse(object.body.toString("utf8")), binaryOffset: 0 };
}

function violations(complexity, budget) {
  return Object.entries(budget)
    .filter(([metric, limit]) => Number(complexity?.[metric] ?? 0) > limit)
    .map(([metric, limit]) => ({ metric, value: Number(complexity[metric]), limit }));
}

function readImageDimensions(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null;
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buffer.length) {
      if (buffer[offset] !== 0xff) { offset += 1; continue; }
      const marker = buffer[offset + 1];
      const size = buffer.readUInt16BE(offset + 2);
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
        return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
      }
      if (size < 2) break;
      offset += 2 + size;
    }
  }
  return null;
}
