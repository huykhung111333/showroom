import path from "node:path";
import { Readable } from "node:stream";
import {
  MissingStorageObjectError,
  StorageOperationError,
} from "../storageErrors.js";
import { validateStorageKey } from "../storageKey.js";
import { streamToSha256 } from "../storageStream.js";

export function createPublicR2StorageProvider({ config, fetchImpl = fetch }) {
  const publicBaseUrl = config.publicBaseUrl;

  return {
    name: "r2",
    capabilities: { directUpload: false },
    validateKey: validateStorageKey,
    resolvePublicUrl(key) {
      return `${publicBaseUrl}/${validateStorageKey(key)}`;
    },
    async ensureReady() {
      const response = await fetchImpl(`${publicBaseUrl}/healthz`, {
        method: "HEAD",
      });
      if (!response.ok) {
        throw new StorageOperationError("public R2 readiness check");
      }
    },
    async exists(key) {
      const response = await fetchImpl(resolveUrl(key), { method: "HEAD" });
      if (response.status === 404) return false;
      if (!response.ok) throw new StorageOperationError("public R2 HEAD");
      return true;
    },
    async inspect(key) {
      const normalizedKey = validateStorageKey(key);
      const response = await fetchImpl(resolveUrl(normalizedKey), {
        method: "HEAD",
      });
      if (response.status === 404) throw new MissingStorageObjectError(normalizedKey);
      if (!response.ok) throw new StorageOperationError("public R2 HEAD");
      return {
        key: normalizedKey,
        extension: path.extname(normalizedKey).toLowerCase(),
        mimeType: response.headers.get("content-type") ?? "application/octet-stream",
        sizeBytes: Number(response.headers.get("content-length") ?? 0),
        etag: response.headers.get("etag")?.replace(/^"|"$/g, "") ?? null,
        checksum: null,
      };
    },
    async readHeader(key, length = 128) {
      const normalizedKey = validateStorageKey(key);
      const boundedLength = Math.max(1, Math.min(Number(length) || 128, 4096));
      const response = await fetchImpl(resolveUrl(normalizedKey), {
        headers: { Range: `bytes=0-${boundedLength - 1}` },
      });
      if (response.status === 404) throw new MissingStorageObjectError(normalizedKey);
      if (!response.ok) throw new StorageOperationError("public R2 Range GET");
      return Buffer.from(await response.arrayBuffer());
    },
    async readRange(key, offset, length) {
      const normalizedKey = validateStorageKey(key);
      const boundedOffset = Number(offset);
      const boundedLength = Number(length);
      if (!Number.isInteger(boundedOffset) || boundedOffset < 0 || !Number.isInteger(boundedLength) || boundedLength < 1 || boundedLength > 16 * 1024 * 1024) {
        throw new StorageOperationError("public R2 bounded range read");
      }
      const response = await fetchImpl(resolveUrl(normalizedKey), {
        headers: { Range: `bytes=${boundedOffset}-${boundedOffset + boundedLength - 1}` },
      });
      if (response.status === 404) throw new MissingStorageObjectError(normalizedKey);
      if (!response.ok) throw new StorageOperationError("public R2 Range GET");
      return Buffer.from(await response.arrayBuffer());
    },
    async hashObject(key, { maxBytes, expectedSizeBytes = null, signal } = {}) {
      const normalizedKey = validateStorageKey(key);
      const response = await fetchImpl(resolveUrl(normalizedKey), { signal });
      if (response.status === 404) throw new MissingStorageObjectError(normalizedKey);
      if (!response.ok || !response.body) throw new StorageOperationError("public R2 streamed hash GET");
      const contentLength = Number(response.headers.get("content-length"));
      if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
        throw new StorageOperationError("public R2 streamed hash GET");
      }
      if (expectedSizeBytes !== null && contentLength !== Number(expectedSizeBytes)) {
        throw new StorageOperationError("public R2 streamed hash GET");
      }
      return streamToSha256(Readable.fromWeb(response.body), {
        maxBytes,
        expectedSizeBytes: contentLength,
        signal,
      });
    },
    async putObject() {
      throw new StorageOperationError("public R2 put");
    },
    async listObjects() {
      throw new StorageOperationError("public R2 listing");
    },
    async listObjectsPage() {
      throw new StorageOperationError("public R2 listing");
    },
  };

  function resolveUrl(key) {
    return `${publicBaseUrl}/${validateStorageKey(key)}`;
  }
}
