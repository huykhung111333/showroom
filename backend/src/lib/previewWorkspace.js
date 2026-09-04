import path from "node:path";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { storageConfig, storageProvider } from "./storageProvider.js";
import { StorageOperationError } from "./storageErrors.js";

const MAX_GLTF_DEPENDENCIES = 64;

export async function materializePreviewWorkspace(sourceAsset, expectedFingerprint, { signal } = {}) {
  if (typeof storageProvider.downloadToFile !== "function") {
    throw codedError("PREVIEW_STORAGE_UNAVAILABLE");
  }
  const workspace = await mkdtemp(path.join(os.tmpdir(), "showroom-preview-v2-"));
  try {
    const extension = path.extname(sourceAsset.key).toLowerCase();
    const entryName = `source${extension}`;
    const entryPath = path.join(workspace, entryName);
    const result = await storageProvider.downloadToFile(sourceAsset.key, entryPath, {
      maxBytes: storageConfig.maxBytesByKind[sourceAsset.kind],
      expectedSizeBytes: sourceAsset.sizeBytes,
      signal,
    });
    if (result.sha256 !== expectedFingerprint) throw codedError("PREVIEW_SOURCE_CHANGED");

    if (extension === ".gltf") {
      await materializeGltfDependencies({
        sourceAsset,
        workspace,
        entryName,
        signal,
      });
    }
    return { workspace, entryName };
  } catch (error) {
    await rm(workspace, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

export async function removePreviewWorkspace(workspace) {
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => {});
}

export function resolveGltfDependencyUri(sourceKey, uri) {
  if (typeof uri !== "string" || !uri || uri.length > 1024) throw codedError("PREVIEW_INVALID_DEPENDENCY");
  if (uri.startsWith("data:")) return null;
  if (uri.includes("\\") || uri.includes("?") || uri.includes("#") || /^[a-z][a-z0-9+.-]*:/i.test(uri) || uri.startsWith("/")) {
    throw codedError("PREVIEW_INVALID_DEPENDENCY");
  }
  const sourceDirectory = path.posix.dirname(sourceKey);
  const key = path.posix.normalize(path.posix.join(sourceDirectory, uri));
  if (!key.startsWith(`${sourceDirectory}/`) || key.includes("..") || !key) throw codedError("PREVIEW_INVALID_DEPENDENCY");
  return { key, localName: uri };
}

export function collectGltfDependencyKeys(sourceKey, document) {
  const uris = [
    ...(Array.isArray(document?.buffers) ? document.buffers : []).map((item) => item?.uri),
    ...(Array.isArray(document?.images) ? document.images : []).map((item) => item?.uri),
  ].filter(Boolean);
  if (uris.length > MAX_GLTF_DEPENDENCIES) throw codedError("PREVIEW_INVALID_DEPENDENCY");
  const unique = new Map();
  for (const uri of uris) {
    const dependency = resolveGltfDependencyUri(sourceKey, uri);
    if (dependency) unique.set(dependency.localName, dependency.key);
  }
  if (unique.size > MAX_GLTF_DEPENDENCIES) throw codedError("PREVIEW_INVALID_DEPENDENCY");
  return unique;
}

async function materializeGltfDependencies({ sourceAsset, workspace, entryName, signal }) {
  let document;
  try {
    document = JSON.parse(await readFile(path.join(workspace, entryName), "utf8"));
  } catch {
    throw codedError("PREVIEW_RENDER_FAILED");
  }
  const unique = collectGltfDependencyKeys(sourceAsset.key, document);
  for (const [localName, storageKey] of unique) {
    const destination = path.resolve(workspace, ...localName.split("/"));
    const inside = path.relative(workspace, destination);
    if (inside.startsWith("..") || path.isAbsolute(inside)) throw codedError("PREVIEW_INVALID_DEPENDENCY");
    await mkdir(path.dirname(destination), { recursive: true });
    await storageProvider.downloadToFile(storageKey, destination, {
      maxBytes: storageConfig.maxBytesByKind.MODEL,
      signal,
    });
  }
}

function codedError(code) {
  const error = new StorageOperationError("preview workspace");
  error.code = code;
  return error;
}
