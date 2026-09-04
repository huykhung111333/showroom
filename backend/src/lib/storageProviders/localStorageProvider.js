import { createHash } from "node:crypto";
import { constants, createReadStream, createWriteStream } from "node:fs";
import { access, link, mkdir, open, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import {
  InvalidStorageKeyError,
  MissingStorageObjectError,
  StorageObjectAlreadyExistsError,
  StorageObjectGenerationChangedError,
  StorageOperationError,
} from "../storageErrors.js";
import { validateStorageKey } from "../storageKey.js";
import { streamToFileWithSha256, streamToSha256 } from "../storageStream.js";

export { InvalidStorageKeyError, MissingStorageObjectError };

const TEST_STORAGE_DIRECTORY = process.env.NODE_ENV === "test"
  ? process.env.TEST_LOCAL_STORAGE_DIRECTORY?.trim()
  : null;

// Test runners supply an isolated fixture root. Runtime local storage remains
// the repository's backend/storage directory and cannot be redirected by this
// test-only variable in development or production.
export const STORAGE_DIRECTORY = TEST_STORAGE_DIRECTORY
  ? path.resolve(TEST_STORAGE_DIRECTORY)
  : fileURLToPath(new URL("../../../storage", import.meta.url));
export const QUARANTINE_DIRECTORY = TEST_STORAGE_DIRECTORY
  ? path.resolve(TEST_STORAGE_DIRECTORY, "..", "cleanup-quarantine")
  : fileURLToPath(new URL("../../../storage-private/cleanup-quarantine", import.meta.url));

const MIME_TYPES = {
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".hdr": "image/vnd.radiance",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

export const localStorageProvider = {
  name: "local",
  capabilities: {
    directUpload: false,
    profileMediaWrite: true,
    signedRead: false,
    authenticatedRead: true,
    safeProfileMediaDelete: true,
    safePreviewArtifactDelete: true,
    verifiedQuarantine: true,
  },
  validateKey,
  resolvePublicUrl,
  exists,
  inspect,
  readHeader,
  readRange,
  readObject,
  putObject,
  putFile,
  downloadToFile,
  hashObject,
  promoteObject,
  quarantineObject,
  deleteObject,
  ensureReady,
  listObjectsPage() { return { objects: [], nextCursor: null, complete: true }; },
  listObjects() { return []; },
};

export function validateKey(value) {
  let candidate = value;
  if (typeof candidate === "string" && !/^https?:\/\//i.test(candidate.trim())) {
    candidate = candidate.trim().replace(/^\/+/, "").replace(/^storage\/+/i, "");
    candidate = candidate.split("/").filter(Boolean).join("/");
  }
  const key = validateStorageKey(candidate);
  const segments = key.split("/");
  const fullPath = path.resolve(STORAGE_DIRECTORY, ...segments);
  const relative = path.relative(STORAGE_DIRECTORY, fullPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new InvalidStorageKeyError("Asset key resolves outside storage");
  }
  return segments.join("/");
}

async function ensureReady() {
  await mkdir(STORAGE_DIRECTORY, { recursive: true });
  await mkdir(QUARANTINE_DIRECTORY, { recursive: true, mode: 0o700 });
  await access(STORAGE_DIRECTORY, constants.R_OK | constants.W_OK);
  await access(QUARANTINE_DIRECTORY, constants.R_OK | constants.W_OK);
}

function resolvePublicUrl(key, req) {
  const normalizedKey = validateKey(key);
  if (isReservedQuarantineKey(normalizedKey)) {
    throw new InvalidStorageKeyError("Cleanup quarantine objects are private");
  }
  const configuredBase = (process.env.PUBLIC_STORAGE_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const base = configuredBase || `${req.protocol}://${req.get("host")}/storage`;
  return `${base}/${normalizedKey}`;
}

async function exists(key) {
  try {
    await access(resolvePath(key), constants.R_OK);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function inspect(key) {
  const normalizedKey = validateKey(key);
  let details;
  try {
    details = await stat(resolvePath(normalizedKey), { bigint: true });
  } catch (error) {
    if (error.code === "ENOENT") throw new MissingStorageObjectError(normalizedKey);
    throw error;
  }
  if (!details.isFile()) {
    throw new MissingStorageObjectError(normalizedKey);
  }
  const extension = path.extname(normalizedKey).toLowerCase();
  return {
    key: normalizedKey,
    extension,
    mimeType: MIME_TYPES[extension] ?? "application/octet-stream",
    sizeBytes: Number(details.size),
    lastModified: new Date(Number(details.mtimeNs / 1_000_000n)),
    generation: localGeneration(details),
    etag: null,
    checksum: null,
  };
}

async function readHeader(key, length = 128) {
  const normalizedKey = validateKey(key);
  let handle;
  try {
    handle = await open(resolvePath(normalizedKey), "r");
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } catch (error) {
    if (error.code === "ENOENT") throw new MissingStorageObjectError(normalizedKey);
    throw error;
  } finally {
    await handle?.close();
  }
}

async function readRange(key, offset, length) {
  const normalizedKey = validateKey(key);
  const boundedOffset = Number(offset);
  const boundedLength = Number(length);
  if (!Number.isInteger(boundedOffset) || boundedOffset < 0 || !Number.isInteger(boundedLength) || boundedLength < 1 || boundedLength > 16 * 1024 * 1024) {
    throw new StorageOperationError("bounded range read");
  }
  let handle;
  try {
    handle = await open(resolvePath(normalizedKey), "r");
    const buffer = Buffer.alloc(boundedLength);
    const { bytesRead } = await handle.read(buffer, 0, boundedLength, boundedOffset);
    return buffer.subarray(0, bytesRead);
  } catch (error) {
    if (error.code === "ENOENT") throw new MissingStorageObjectError(normalizedKey);
    throw error;
  } finally {
    await handle?.close();
  }
}

async function putObject(key, body, contentType = null, { ifNoneMatch = false } = {}) {
  const normalizedKey = validateKey(key);
  assertOrdinaryWritableKey(normalizedKey);
  const fullPath = resolvePath(normalizedKey);
  await mkdir(path.dirname(fullPath), { recursive: true });
  try {
    await writeFile(fullPath, body, ifNoneMatch ? { flag: "wx" } : undefined);
  } catch (error) {
    if (ifNoneMatch && error?.code === "EEXIST") throw new StorageObjectAlreadyExistsError(normalizedKey);
    throw error;
  }
  return {
    key: normalizedKey,
    contentType: contentType ?? MIME_TYPES[path.extname(normalizedKey).toLowerCase()] ?? "application/octet-stream",
    sizeBytes: Buffer.byteLength(body),
  };
}

async function readObject(key, { maxBytes = 5 * 1024 * 1024 } = {}) {
  const normalizedKey = validateKey(key);
  const boundedMaxBytes = normalizeProfileMediaReadLimit(maxBytes);
  let handle;
  try {
    handle = await open(resolvePath(normalizedKey), "r");
    const details = await handle.stat();
    if (!details.isFile() || details.size > boundedMaxBytes) {
      throw new StorageOperationError("bounded read");
    }
    const buffer = Buffer.alloc(boundedMaxBytes + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > boundedMaxBytes) throw new StorageOperationError("bounded read");
    const body = buffer.subarray(0, bytesRead);
    return {
      key: normalizedKey,
      body,
      contentType: MIME_TYPES[path.extname(normalizedKey).toLowerCase()] ?? "application/octet-stream",
      sizeBytes: body.length,
    };
  } catch (error) {
    if (error.code === "ENOENT") throw new MissingStorageObjectError(normalizedKey);
    throw error;
  } finally {
    await handle?.close();
  }
}

async function promoteObject(sourceKey, destinationKey) {
  const normalizedSourceKey = validateKey(sourceKey);
  const normalizedDestinationKey = validateKey(destinationKey);
  assertOrdinaryWritableKey(normalizedSourceKey);
  assertOrdinaryWritableKey(normalizedDestinationKey);
  const destinationPath = resolvePath(normalizedDestinationKey);
  await mkdir(path.dirname(destinationPath), { recursive: true });
  try {
    await link(resolvePath(normalizedSourceKey), destinationPath);
    await unlink(resolvePath(normalizedSourceKey));
  } catch (error) {
    if (error.code === "ENOENT") throw new MissingStorageObjectError(normalizedSourceKey);
    if (error.code === "EEXIST") throw new StorageOperationError("promote destination collision");
    throw error;
  }
}

async function quarantineObject(sourceKey, destinationKey, { sourceIdentity } = {}) {
  const normalizedSourceKey = validateKey(sourceKey);
  const normalizedDestinationKey = validateKey(destinationKey);
  assertOrdinaryWritableKey(normalizedSourceKey);
  const match = /^cleanup-quarantine\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\/(.+)$/.exec(normalizedDestinationKey);
  if (!match || match[2] !== normalizedSourceKey) {
    throw new StorageOperationError("cleanup quarantine destination");
  }
  const sourcePath = resolvePath(normalizedSourceKey);
  const destinationPath = resolvePath(normalizedDestinationKey);
  await mkdir(path.dirname(destinationPath), { recursive: true });
  let sourceHandle;
  let destinationHandle;
  let createdDestination = false;
  try {
    sourceHandle = await open(sourcePath, "r");
    const before = await inspectHandle(sourceHandle, normalizedSourceKey);
    if (!matchesLocalIdentity(before, sourceIdentity)) {
      throw new StorageOperationError("cleanup quarantine source identity");
    }
    try {
      destinationHandle = await open(destinationPath, "wx+", 0o600);
      createdDestination = true;
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      return await reconcileExistingQuarantine({
        sourceHandle,
        sourceIdentity: before,
        destinationPath,
        destinationKey: normalizedDestinationKey,
      });
    }

    const sourceChecksum = await copyAndHashHandle(sourceHandle, destinationHandle, before.sizeBytes);
    await destinationHandle.sync();
    const [after, destination] = await Promise.all([
      inspectHandle(sourceHandle, normalizedSourceKey),
      inspectHandle(destinationHandle, normalizedDestinationKey),
    ]);
    const destinationChecksum = await hashHandle(destinationHandle, destination.sizeBytes);
    const currentPathIdentity = await inspect(normalizedSourceKey);
    if (!matchesLocalIdentity(after, before)
      || !matchesLocalIdentity(currentPathIdentity, before)
      || destination.sizeBytes !== before.sizeBytes
      || sourceChecksum !== destinationChecksum) {
      throw new StorageOperationError("cleanup quarantine verification");
    }
    return quarantineResult(normalizedDestinationKey, before, destinationChecksum);
  } catch (error) {
    if (error?.code === "ENOENT") throw new MissingStorageObjectError(normalizedSourceKey);
    if (createdDestination) await unlink(destinationPath).catch(() => {});
    throw error;
  } finally {
    await destinationHandle?.close().catch(() => {});
    await sourceHandle?.close().catch(() => {});
  }
}

async function putFile(
  key,
  sourcePath,
  contentType = null,
  { ifNoneMatch = false, signal } = {},
) {
  const normalizedKey = validateKey(key);
  assertOrdinaryWritableKey(normalizedKey);
  const destinationPath = resolvePath(normalizedKey);
  const details = await stat(sourcePath).catch(() => null);
  if (!details?.isFile() || !Number.isSafeInteger(details.size) || details.size < 0) {
    throw new StorageOperationError("streamed put");
  }
  await mkdir(path.dirname(destinationPath), { recursive: true });
  const flags = ifNoneMatch ? "wx" : "w";
  try {
    await pipeline(
      createReadStream(sourcePath),
      createWriteStream(destinationPath, { flags }),
      { signal },
    );
  } catch (error) {
    if (ifNoneMatch && error?.code === "EEXIST") {
      throw new StorageObjectAlreadyExistsError(normalizedKey);
    }
    await unlink(destinationPath).catch(() => {});
    throw new StorageOperationError("streamed put");
  }
  return {
    key: normalizedKey,
    contentType: contentType ?? MIME_TYPES[path.extname(normalizedKey).toLowerCase()] ?? "application/octet-stream",
    sizeBytes: details.size,
  };
}

async function downloadToFile(
  key,
  destinationPath,
  { maxBytes, expectedSizeBytes = null, signal } = {},
) {
  const normalizedKey = validateKey(key);
  const sourcePath = resolvePath(normalizedKey);
  const details = await stat(sourcePath).catch((error) => {
    if (error?.code === "ENOENT") throw new MissingStorageObjectError(normalizedKey);
    throw error;
  });
  if (!details.isFile()) throw new MissingStorageObjectError(normalizedKey);
  if (expectedSizeBytes !== null && details.size !== Number(expectedSizeBytes)) {
    throw new StorageObjectGenerationChangedError(normalizedKey);
  }
  const streamed = await streamToFileWithSha256(createReadStream(sourcePath), destinationPath, {
    maxBytes,
    expectedSizeBytes: details.size,
    signal,
  });
  return {
    key: normalizedKey,
    ...streamed,
    contentType: MIME_TYPES[path.extname(normalizedKey).toLowerCase()] ?? "application/octet-stream",
    metadata: {},
  };
}

async function hashObject(key, { maxBytes, expectedSizeBytes = null, signal } = {}) {
  const normalizedKey = validateKey(key);
  const sourcePath = resolvePath(normalizedKey);
  const details = await stat(sourcePath).catch((error) => {
    if (error?.code === "ENOENT") throw new MissingStorageObjectError(normalizedKey);
    throw error;
  });
  if (!details.isFile()) throw new MissingStorageObjectError(normalizedKey);
  if (expectedSizeBytes !== null && details.size !== Number(expectedSizeBytes)) {
    throw new StorageObjectGenerationChangedError(normalizedKey);
  }
  return streamToSha256(createReadStream(sourcePath), {
    maxBytes,
    expectedSizeBytes: details.size,
    signal,
  });
}

async function deleteObject(key, { allowCleanupQuarantine = false } = {}) {
  const normalizedKey = validateKey(key);
  if (isReservedQuarantineKey(normalizedKey) && !allowCleanupQuarantine) {
    throw new InvalidStorageKeyError("Cleanup quarantine deletion requires explicit authorization");
  }
  try {
    await unlink(resolvePath(normalizedKey));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function normalizeProfileMediaReadLimit(maxBytes) {
  const parsed = Number(maxBytes);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new StorageOperationError("bounded read");
  }
  return Math.min(parsed, 5 * 1024 * 1024);
}

function matchesLocalIdentity(actual, expected) {
  return Boolean(expected?.generation)
    && actual.sizeBytes === expected.sizeBytes
    && actual.generation === expected.generation;
}

async function inspectHandle(handle, key) {
  const details = await handle.stat({ bigint: true });
  if (!details.isFile()) throw new MissingStorageObjectError(key);
  const extension = path.extname(key).toLowerCase();
  return {
    key,
    extension,
    mimeType: MIME_TYPES[extension] ?? "application/octet-stream",
    sizeBytes: Number(details.size),
    lastModified: new Date(Number(details.mtimeNs / 1_000_000n)),
    generation: localGeneration(details),
    etag: null,
    checksum: null,
  };
}

function localGeneration(details) {
  return [details.dev, details.ino, details.size, details.mtimeNs, details.ctimeNs]
    .map((value) => value.toString())
    .join(":");
}

async function copyAndHashHandle(source, destination, sizeBytes) {
  const hash = createHash("sha256");
  const buffer = Buffer.alloc(Math.min(1024 * 1024, Math.max(1, sizeBytes)));
  let position = 0;
  while (position < sizeBytes) {
    const length = Math.min(buffer.length, sizeBytes - position);
    const { bytesRead } = await source.read(buffer, 0, length, position);
    if (bytesRead !== length) throw new StorageOperationError("cleanup quarantine source read");
    hash.update(buffer.subarray(0, bytesRead));
    let written = 0;
    while (written < bytesRead) {
      const result = await destination.write(buffer, written, bytesRead - written, position + written);
      if (result.bytesWritten < 1) throw new StorageOperationError("cleanup quarantine destination write");
      written += result.bytesWritten;
    }
    position += bytesRead;
  }
  return hash.digest("hex");
}

async function hashHandle(handle, sizeBytes) {
  const hash = createHash("sha256");
  const buffer = Buffer.alloc(Math.min(1024 * 1024, Math.max(1, sizeBytes)));
  let position = 0;
  while (position < sizeBytes) {
    const length = Math.min(buffer.length, sizeBytes - position);
    const { bytesRead } = await handle.read(buffer, 0, length, position);
    if (bytesRead !== length) throw new StorageOperationError("cleanup quarantine verification read");
    hash.update(buffer.subarray(0, bytesRead));
    position += bytesRead;
  }
  return hash.digest("hex");
}

async function reconcileExistingQuarantine({ sourceHandle, sourceIdentity, destinationPath, destinationKey }) {
  const destinationHandle = await open(destinationPath, "r");
  try {
    const [after, destination] = await Promise.all([
      inspectHandle(sourceHandle, sourceIdentity.key),
      inspectHandle(destinationHandle, destinationKey),
    ]);
    if (!matchesLocalIdentity(after, sourceIdentity) || destination.sizeBytes !== sourceIdentity.sizeBytes) {
      throw new StorageObjectAlreadyExistsError(destinationKey);
    }
    const [sourceChecksum, destinationChecksum] = await Promise.all([
      hashHandle(sourceHandle, sourceIdentity.sizeBytes),
      hashHandle(destinationHandle, destination.sizeBytes),
    ]);
    const currentPathIdentity = await inspect(sourceIdentity.key);
    if (!matchesLocalIdentity(currentPathIdentity, sourceIdentity)) {
      throw new StorageObjectGenerationChangedError(sourceIdentity.key);
    }
    if (sourceChecksum !== destinationChecksum) throw new StorageObjectAlreadyExistsError(destinationKey);
    return quarantineResult(destinationKey, sourceIdentity, destinationChecksum);
  } finally {
    await destinationHandle.close();
  }
}

function quarantineResult(key, sourceIdentity, checksum) {
  return {
    key,
    sizeBytes: sourceIdentity.sizeBytes,
    checksum: `sha256:${checksum}`,
    contentType: sourceIdentity.mimeType,
  };
}

function isQuarantineKey(key) {
  return key.startsWith("cleanup-quarantine/");
}

function isReservedQuarantineKey(key) {
  return /^cleanup-quarantine\//i.test(key);
}

function assertOrdinaryWritableKey(key) {
  if (isReservedQuarantineKey(key)) {
    throw new InvalidStorageKeyError("Cleanup quarantine writes require quarantineObject");
  }
}

function resolvePath(key) {
  const normalizedKey = validateKey(key);
  if (isQuarantineKey(normalizedKey)) {
    return path.resolve(QUARANTINE_DIRECTORY, ...normalizedKey.slice("cleanup-quarantine/".length).split("/"));
  }
  return path.resolve(STORAGE_DIRECTORY, ...normalizedKey.split("/"));
}
