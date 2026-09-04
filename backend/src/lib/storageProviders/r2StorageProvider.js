import { createHash } from "node:crypto";
import path from "node:path";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl as awsGetSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  MissingStorageObjectError,
  StorageObjectAlreadyExistsError,
  StorageObjectGenerationChangedError,
  StorageOperationError,
} from "../storageErrors.js";
import { validateStorageKey } from "../storageKey.js";
import { streamToFileWithSha256, streamToSha256 } from "../storageStream.js";

function isReservedQuarantineKey(key) {
  return /^cleanup-quarantine\//i.test(key);
}

function assertOrdinaryWritableKey(key) {
  if (isReservedQuarantineKey(key)) {
    throw new StorageOperationError("cleanup quarantine writes require quarantineObject");
  }
}

export function createR2StorageProvider({ config, client, getSignedUrl = awsGetSignedUrl }) {
  const r2Client =
    client ??
    new S3Client({
      region: "auto",
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
        ...(config.sessionToken ? { sessionToken: config.sessionToken } : {}),
      },
    });
  const bucket = config.bucketName;

  async function objectExists(key) {
    try {
      await r2Client.send(new HeadObjectCommand({ Bucket: bucket, Key: validateStorageKey(key) }));
      return true;
    } catch (error) {
      if (isMissing(error)) return false;
      throw sanitizeError("HEAD", error);
    }
  }

  return {
    name: "r2",
    capabilities: {
      directUpload: true,
      profileMediaWrite: true,
      signedRead: true,
      authenticatedRead: false,
      safeProfileMediaDelete: false,
      safePreviewArtifactDelete: false,
    },
    validateKey: validateStorageKey,
    resolvePublicUrl(key) {
      const normalizedKey = validateStorageKey(key);
      assertOrdinaryWritableKey(normalizedKey);
      return `${config.publicBaseUrl}/${normalizedKey}`;
    },
    async ensureReady() {
      await send("readiness check", new HeadObjectCommand({ Bucket: bucket, Key: "__healthcheck__" }), {
        missingIsReady: true,
      });
    },
    async exists(key) {
      return objectExists(key);
    },
    async inspect(key, { signal } = {}) {
      const normalizedKey = validateStorageKey(key);
      const response = await send(
        "HEAD",
        new HeadObjectCommand({ Bucket: bucket, Key: normalizedKey }),
        { signal },
      );
      return {
        key: normalizedKey,
        extension: path.extname(normalizedKey).toLowerCase(),
        mimeType: response.ContentType ?? "application/octet-stream",
        contentType: response.ContentType ?? "application/octet-stream",
        sizeBytes: Number(response.ContentLength ?? 0),
        lastModified: response.LastModified ?? null,
        etag: response.ETag?.replace(/^"|"$/g, "") ?? null,
        checksum:
          response.ChecksumSHA256 ??
          response.ChecksumSHA1 ??
          response.ChecksumCRC32C ??
          response.ChecksumCRC32 ??
          null,
        metadata: normalizeResponseMetadata(response.Metadata),
        cacheControl: response.CacheControl ?? null,
        contentDisposition: response.ContentDisposition ?? null,
        contentEncoding: response.ContentEncoding ?? null,
        contentLanguage: response.ContentLanguage ?? null,
        expires: response.Expires?.toISOString?.() ?? null,
      };
    },
    async readHeader(key, length = 128) {
      const normalizedKey = validateStorageKey(key);
      const boundedLength = Math.max(1, Math.min(Number(length) || 128, 4096));
      const response = await send(
        "Range GET",
        new GetObjectCommand({
          Bucket: bucket,
          Key: normalizedKey,
          Range: `bytes=0-${boundedLength - 1}`,
        }),
      );
      return Buffer.from(await response.Body.transformToByteArray());
    },
    async readRange(key, offset, length) {
      const normalizedKey = validateStorageKey(key);
      const boundedOffset = normalizeRangeOffset(offset);
      const boundedLength = normalizeRangeLength(length);
      const response = await send("Range GET", new GetObjectCommand({
        Bucket: bucket,
        Key: normalizedKey,
        Range: `bytes=${boundedOffset}-${boundedOffset + boundedLength - 1}`,
      }));
      return Buffer.from(await response.Body.transformToByteArray());
    },
    async createPresignedUpload({ key, contentType, expiresIn }) {
      const normalizedKey = validateStorageKey(key);
      assertOrdinaryWritableKey(normalizedKey);
      const command = new PutObjectCommand({
        Bucket: bucket,
        Key: normalizedKey,
        ContentType: contentType,
        IfNoneMatch: "*",
      });
      try {
        return {
          url: await getSignedUrl(r2Client, command, { expiresIn }),
          method: "PUT",
          headers: {
            "Content-Type": contentType,
            "If-None-Match": "*",
          },
          expiresIn,
        };
      } catch (error) {
        throw sanitizeError("presign", error);
      }
    },
    async createPresignedRead({ key, expiresIn = 300 }) {
      const normalizedKey = validateStorageKey(key);
      assertOrdinaryWritableKey(normalizedKey);
      try {
        return {
          url: await getSignedUrl(
            r2Client,
            new GetObjectCommand({ Bucket: bucket, Key: normalizedKey }),
            { expiresIn },
          ),
          method: "GET",
          headers: {},
          expiresIn,
        };
      } catch (error) {
        throw sanitizeError("presign private read", error);
      }
    },
    async readObject(key, { maxBytes = 5 * 1024 * 1024 } = {}) {
      const normalizedKey = validateStorageKey(key);
      const boundedMaxBytes = normalizeProfileMediaReadLimit(maxBytes);
      const metadata = await send(
        "HEAD bounded read",
        new HeadObjectCommand({ Bucket: bucket, Key: normalizedKey }),
      );
      const declaredSize = Number(metadata.ContentLength ?? 0);
      if (!Number.isFinite(declaredSize) || declaredSize < 0 || declaredSize > boundedMaxBytes) {
        throw new StorageOperationError("bounded read");
      }
      const response = await send(
        "bounded GET",
        new GetObjectCommand({ Bucket: bucket, Key: normalizedKey }),
      );
      const body = await readBoundedBody(response.Body, boundedMaxBytes);
      return {
        key: normalizedKey,
        body,
        contentType: metadata.ContentType ?? "application/octet-stream",
        sizeBytes: body.length,
      };
    },
    async putObject(key, body, contentType = "application/octet-stream", { ifNoneMatch = false } = {}) {
      const normalizedKey = validateStorageKey(key);
      try {
        await r2Client.send(new PutObjectCommand({
          Bucket: bucket,
          Key: normalizedKey,
          Body: body,
          ContentType: contentType,
          ...(ifNoneMatch ? { IfNoneMatch: "*" } : {}),
        }));
      } catch (error) {
        if (ifNoneMatch && isPreconditionFailed(error)) {
          throw new StorageObjectAlreadyExistsError(normalizedKey);
        }
        throw sanitizeError("put", error);
      }
      return { key: normalizedKey, contentType, sizeBytes: Buffer.byteLength(body) };
    },
    async putFile(
      key,
      filePath,
      contentType = "application/octet-stream",
      { ifNoneMatch = false, metadata = null, signal } = {},
    ) {
      const normalizedKey = validateStorageKey(key);
      const details = await stat(filePath).catch(() => null);
      if (!details?.isFile() || !Number.isSafeInteger(details.size) || details.size < 0) {
        throw new StorageOperationError("streamed put");
      }
      const body = createReadStream(filePath);
      try {
        await r2Client.send(new PutObjectCommand({
          Bucket: bucket,
          Key: normalizedKey,
          Body: body,
          ContentLength: details.size,
          ContentType: contentType,
          Metadata: normalizeObjectMetadata(metadata),
          ...(ifNoneMatch ? { IfNoneMatch: "*" } : {}),
        }), signal ? { abortSignal: signal } : undefined);
      } catch (error) {
        if (ifNoneMatch && isPreconditionFailed(error)) {
          throw new StorageObjectAlreadyExistsError(normalizedKey);
        }
        throw sanitizeError("streamed put", error);
      } finally {
        body.destroy();
      }
      return { key: normalizedKey, contentType, sizeBytes: details.size };
    },
    async downloadToFile(
      key,
      destinationPath,
      { maxBytes, expectedSizeBytes = null, signal } = {},
    ) {
      const normalizedKey = validateStorageKey(key);
      const response = await send(
        "streamed GET",
        new GetObjectCommand({ Bucket: bucket, Key: normalizedKey }),
        { signal },
      );
      const declaredSize = Number(response.ContentLength);
      if (!response.Body || !Number.isSafeInteger(declaredSize) || declaredSize < 0) {
        throw new StorageOperationError("streamed GET");
      }
      if (expectedSizeBytes !== null && declaredSize !== Number(expectedSizeBytes)) {
        response.Body.destroy?.();
        throw new StorageObjectGenerationChangedError(normalizedKey);
      }
      const streamed = await streamToFileWithSha256(response.Body, destinationPath, {
        maxBytes,
        expectedSizeBytes: declaredSize,
        signal,
      });
      return {
        key: normalizedKey,
        ...streamed,
        contentType: response.ContentType ?? "application/octet-stream",
        metadata: normalizeResponseMetadata(response.Metadata),
      };
    },
    async hashObject(key, { maxBytes, expectedSizeBytes = null, signal } = {}) {
      const normalizedKey = validateStorageKey(key);
      const response = await send(
        "streamed hash GET",
        new GetObjectCommand({ Bucket: bucket, Key: normalizedKey }),
        { signal },
      );
      const declaredSize = Number(response.ContentLength);
      if (!response.Body || !Number.isSafeInteger(declaredSize) || declaredSize < 0) {
        throw new StorageOperationError("streamed hash GET");
      }
      if (expectedSizeBytes !== null && declaredSize !== Number(expectedSizeBytes)) {
        response.Body.destroy?.();
        throw new StorageObjectGenerationChangedError(normalizedKey);
      }
      return streamToSha256(response.Body, {
        maxBytes,
        expectedSizeBytes: declaredSize,
        signal,
      });
    },
    async promoteObject(sourceKey, destinationKey, { sourceIdentity = null, deleteSource = false } = {}) {
      const normalizedSourceKey = validateStorageKey(sourceKey);
      const normalizedDestinationKey = validateStorageKey(destinationKey);
      if (!sourceIdentity?.etag) {
        throw new StorageOperationError("promote source identity");
      }
      let source;
      try {
        source = await r2Client.send(new GetObjectCommand({
          Bucket: bucket,
          Key: normalizedSourceKey,
          IfMatch: quoteEtag(sourceIdentity.etag),
        }));
      } catch (error) {
        if (isMissing(error)) throw new MissingStorageObjectError(normalizedSourceKey);
        if (isPreconditionFailed(error)) throw new StorageObjectGenerationChangedError(normalizedSourceKey);
        throw sanitizeError("read staged upload", error);
      }
      if (!source.Body || !Number.isFinite(Number(source.ContentLength))) {
        throw new StorageOperationError("read staged upload");
      }
      if (sourceIdentity && Number(source.ContentLength) !== sourceIdentity.sizeBytes) {
        throw new StorageObjectGenerationChangedError(normalizedSourceKey);
      }
      try {
        await r2Client.send(new PutObjectCommand({
          Bucket: bucket,
          Key: normalizedDestinationKey,
          Body: source.Body,
          ContentLength: Number(source.ContentLength),
          ContentType: source.ContentType ?? "application/octet-stream",
          Metadata: source.Metadata,
          IfNoneMatch: "*",
        }));
      } catch (error) {
        if (isPreconditionFailed(error)) {
          throw new StorageObjectAlreadyExistsError(normalizedDestinationKey);
        }
        throw sanitizeError("promote", error);
      }
      if (!deleteSource) return;
      try {
        await send(
          "delete staged upload",
          new DeleteObjectCommand({ Bucket: bucket, Key: normalizedSourceKey }),
          { missingIsReady: true },
        );
      } catch {
        // The promoted final object is valid; stale staged objects can be
        // removed by the bucket lifecycle policy without invalidating it.
      }
    },
    async quarantineObject(sourceKey, destinationKey, { sourceIdentity = null } = {}) {
      const normalizedSourceKey = validateStorageKey(sourceKey);
      const normalizedDestinationKey = validateStorageKey(destinationKey);
      assertOrdinaryWritableKey(normalizedSourceKey);
      const match = /^cleanup-quarantine\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\/(.+)$/.exec(normalizedDestinationKey);
      if (!match || match[2] !== normalizedSourceKey) {
        throw new StorageOperationError("cleanup quarantine destination");
      }
      if (!sourceIdentity?.etag || !Number.isInteger(sourceIdentity.sizeBytes) || sourceIdentity.sizeBytes < 0) {
        throw new StorageOperationError("cleanup quarantine source identity");
      }

      let source;
      try {
        source = await r2Client.send(new GetObjectCommand({
          Bucket: bucket,
          Key: normalizedSourceKey,
          IfMatch: quoteEtag(sourceIdentity.etag),
        }));
      } catch (error) {
        if (isMissing(error)) throw new MissingStorageObjectError(normalizedSourceKey);
        if (isPreconditionFailed(error)) throw new StorageObjectGenerationChangedError(normalizedSourceKey);
        throw sanitizeError("read cleanup source", error);
      }
      const sourceLength = Number(source.ContentLength);
      if (!source.Body || sourceLength !== sourceIdentity.sizeBytes) {
        throw new StorageObjectGenerationChangedError(normalizedSourceKey);
      }

      const sourceHash = createHash("sha256");
      const sourceCounter = { bytes: 0 };
      let copyResult;
      try {
        copyResult = await r2Client.send(new PutObjectCommand({
          Bucket: bucket,
          Key: normalizedDestinationKey,
          Body: Readable.from(hashBodyChunks(source.Body, sourceHash, sourceCounter, sourceLength)),
          ContentLength: sourceLength,
          ContentType: source.ContentType ?? "application/octet-stream",
          Metadata: source.Metadata,
          IfNoneMatch: "*",
        }));
      } catch (error) {
        source.Body.destroy?.();
        try {
          return await reconcileR2Quarantine({
            client: r2Client,
            bucket,
            sourceKey: normalizedSourceKey,
            destinationKey: normalizedDestinationKey,
            sourceIdentity,
          });
        } catch (reconcileError) {
          if (reconcileError?.code === "STORAGE_OBJECT_ALREADY_EXISTS") throw reconcileError;
          if (isPreconditionFailed(error)) throw new StorageObjectAlreadyExistsError(normalizedDestinationKey);
        }
        throw sanitizeError("write cleanup quarantine", error);
      }
      if (sourceCounter.bytes !== sourceLength || !copyResult?.ETag) {
        throw new StorageOperationError("cleanup quarantine copy verification");
      }
      const sourceChecksum = sourceHash.digest("hex");
      const quarantineEtag = String(copyResult.ETag).replace(/^"|"$/g, "");

      let copied;
      try {
        copied = await r2Client.send(new GetObjectCommand({
          Bucket: bucket,
          Key: normalizedDestinationKey,
          IfMatch: quoteEtag(quarantineEtag),
        }));
      } catch (error) {
        if (isMissing(error)) throw new MissingStorageObjectError(normalizedDestinationKey);
        if (isPreconditionFailed(error)) throw new StorageObjectGenerationChangedError(normalizedDestinationKey);
        throw sanitizeError("verify cleanup quarantine", error);
      }
      const copiedLength = Number(copied.ContentLength);
      if (!copied.Body || copiedLength !== sourceLength) {
        throw new StorageObjectGenerationChangedError(normalizedDestinationKey);
      }
      const copiedHash = createHash("sha256");
      const copiedCounter = { bytes: 0 };
      for await (const _chunk of hashBodyChunks(copied.Body, copiedHash, copiedCounter, sourceLength)) {
        // Consume the exact destination generation to verify its full digest.
      }
      const copiedChecksum = copiedHash.digest("hex");
      if (copiedCounter.bytes !== sourceLength || copiedChecksum !== sourceChecksum) {
        throw new StorageOperationError("cleanup quarantine copy verification");
      }
      return {
        key: normalizedDestinationKey,
        sizeBytes: sourceLength,
        contentType: source.ContentType ?? "application/octet-stream",
        checksum: `sha256:${copiedChecksum}`,
        etag: quarantineEtag,
      };
    },
    async deleteObject(key, { allowCleanupQuarantine = false } = {}) {
      const normalizedKey = validateStorageKey(key);
      if (isReservedQuarantineKey(normalizedKey) && !allowCleanupQuarantine) {
        throw new StorageOperationError("cleanup quarantine deletion requires explicit authorization");
      }
      await send(
        "delete",
        new DeleteObjectCommand({ Bucket: bucket, Key: normalizedKey }),
        { missingIsReady: true },
      );
    },
    listObjectsPage,
    async listObjects(prefix, { maxKeys = 1000 } = {}) {
      const objects = [];
      let cursor = null;
      do {
        const page = await listObjectsPage(prefix, { maxKeys, cursor });
        objects.push(...page.objects);
        if (!page.complete && !page.nextCursor) throw new StorageOperationError("list pagination");
        cursor = page.nextCursor;
      } while (cursor);
      return objects;
    },
  };

  async function listObjectsPage(prefix, { maxKeys = 1000, cursor = null } = {}) {
    const normalizedPrefix = normalizeListPrefix(prefix);
    const boundedMaxKeys = normalizeListPageSize(maxKeys);
    const normalizedCursor = normalizeListCursor(cursor);
    const response = await send(
      "list",
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: normalizedPrefix,
        MaxKeys: boundedMaxKeys,
        ...(normalizedCursor ? { ContinuationToken: normalizedCursor } : {}),
      }),
    );
    const nextCursor = response.NextContinuationToken ?? null;
    return {
      objects: (response.Contents ?? []).map((item) => ({
        key: validateStorageKey(item.Key),
        size: Number(item.Size ?? 0),
        lastModified: item.LastModified,
      })),
      nextCursor,
      complete: response.IsTruncated !== true && nextCursor === null,
    };
  }

  async function send(operation, command, options = {}) {
    try {
      return await r2Client.send(command, options.signal ? { abortSignal: options.signal } : undefined);
    } catch (error) {
      if (isMissing(error)) {
        if (options.missingIsReady) return {};
        throw new MissingStorageObjectError(command.input.Key);
      }
      throw sanitizeError(operation, error);
    }
  }
}

function normalizeListPrefix(prefix) {
  if (typeof prefix !== "string" || !prefix.trim()) throw new StorageOperationError("list prefix");
  const trimmed = prefix.trim();
  const hasTrailingSlash = trimmed.endsWith("/");
  const normalized = validateStorageKey(trimmed.replace(/\/+$/, ""));
  return hasTrailingSlash ? `${normalized}/` : normalized;
}

function normalizeListPageSize(maxKeys) {
  const parsed = Number(maxKeys);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
    throw new StorageOperationError("list page size");
  }
  return parsed;
}

function normalizeListCursor(cursor) {
  if (cursor === null || cursor === undefined || cursor === "") return null;
  if (typeof cursor !== "string" || cursor.length > 4096) {
    throw new StorageOperationError("list cursor");
  }
  return cursor;
}

function normalizeObjectMetadata(metadata) {
  if (metadata === null || metadata === undefined) return undefined;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new StorageOperationError("object metadata");
  }
  const entries = Object.entries(metadata);
  if (entries.length > 16) throw new StorageOperationError("object metadata");
  return Object.fromEntries(entries.map(([key, value]) => {
    const normalizedKey = String(key).trim().toLowerCase();
    const normalizedValue = String(value).trim();
    if (!/^[a-z0-9-]{1,64}$/.test(normalizedKey) || !normalizedValue || normalizedValue.length > 1024) {
      throw new StorageOperationError("object metadata");
    }
    return [normalizedKey, normalizedValue];
  }));
}

function normalizeResponseMetadata(metadata) {
  if (!metadata || typeof metadata !== "object") return {};
  return Object.fromEntries(Object.entries(metadata).map(([key, value]) => [
    String(key).toLowerCase(),
    String(value),
  ]));
}

function isMissing(error) {
  return (
    error?.name === "NotFound" ||
    error?.name === "NoSuchKey" ||
    error?.$metadata?.httpStatusCode === 404
  );
}

function isPreconditionFailed(error) {
  return error?.name === "PreconditionFailed" || error?.$metadata?.httpStatusCode === 412;
}

function quoteEtag(etag) {
  const normalized = String(etag).replace(/^"|"$/g, "");
  return `"${normalized}"`;
}

function sanitizeError(operation) {
  return new StorageOperationError(operation);
}

function normalizeProfileMediaReadLimit(maxBytes) {
  const parsed = Number(maxBytes);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new StorageOperationError("bounded read");
  }
  return Math.min(parsed, 5 * 1024 * 1024);
}

function normalizeRangeOffset(offset) {
  const parsed = Number(offset);
  if (!Number.isInteger(parsed) || parsed < 0) throw new StorageOperationError("bounded range read");
  return parsed;
}

function normalizeRangeLength(length) {
  const parsed = Number(length);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 16 * 1024 * 1024) throw new StorageOperationError("bounded range read");
  return parsed;
}

async function readBoundedBody(body, maxBytes) {
  if (!body) throw new StorageOperationError("bounded read");

  if (body[Symbol.asyncIterator]) {
    const chunks = [];
    let size = 0;
    for await (const chunk of body) {
      const buffer = Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBytes) {
        body.destroy?.();
        throw new StorageOperationError("bounded read");
      }
      chunks.push(buffer);
    }
    return Buffer.concat(chunks, size);
  }

  if (typeof body.transformToByteArray !== "function") {
    throw new StorageOperationError("bounded read");
  }
  const buffer = Buffer.from(await body.transformToByteArray());
  if (buffer.length > maxBytes) {
    body.destroy?.();
    throw new StorageOperationError("bounded read");
  }
  return buffer;
}

async function* hashBodyChunks(body, hash, counter, expectedBytes) {
  if (!body?.[Symbol.asyncIterator]) throw new StorageOperationError("cleanup quarantine stream");
  for await (const chunk of body) {
    const buffer = typeof chunk === "number" ? Buffer.from([chunk]) : Buffer.from(chunk);
    counter.bytes += buffer.length;
    if (counter.bytes > expectedBytes) {
      body.destroy?.();
      throw new StorageOperationError("cleanup quarantine stream length");
    }
    hash.update(buffer);
    yield buffer;
  }
}

async function reconcileR2Quarantine({ client, bucket, sourceKey, destinationKey, sourceIdentity }) {
  let source;
  let destination;
  try {
    [source, destination] = await Promise.all([
      client.send(new GetObjectCommand({
        Bucket: bucket,
        Key: sourceKey,
        IfMatch: quoteEtag(sourceIdentity.etag),
      })),
      client.send(new GetObjectCommand({ Bucket: bucket, Key: destinationKey })),
    ]);
  } catch (error) {
    if (isPreconditionFailed(error)) throw new StorageObjectGenerationChangedError(sourceKey);
    if (isMissing(error)) throw error;
    throw sanitizeError("reconcile cleanup quarantine", error);
  }
  const sourceLength = Number(source.ContentLength);
  const destinationLength = Number(destination.ContentLength);
  if (!source.Body || !destination.Body
    || sourceLength !== sourceIdentity.sizeBytes
    || destinationLength !== sourceLength
    || !destination.ETag) {
    throw new StorageObjectAlreadyExistsError(destinationKey);
  }
  const [sourceChecksum, destinationChecksum] = await Promise.all([
    hashExactBody(source.Body, sourceLength),
    hashExactBody(destination.Body, destinationLength),
  ]);
  if (sourceChecksum !== destinationChecksum) {
    throw new StorageObjectAlreadyExistsError(destinationKey);
  }
  return {
    key: destinationKey,
    sizeBytes: sourceLength,
    contentType: source.ContentType ?? "application/octet-stream",
    checksum: `sha256:${destinationChecksum}`,
    etag: String(destination.ETag).replace(/^"|"$/g, ""),
  };
}

async function hashExactBody(body, expectedBytes) {
  const hash = createHash("sha256");
  const counter = { bytes: 0 };
  for await (const _chunk of hashBodyChunks(body, hash, counter, expectedBytes)) {
    // Consume the exact object generation while hashing it.
  }
  if (counter.bytes !== expectedBytes) throw new StorageOperationError("cleanup quarantine stream length");
  return hash.digest("hex");
}
