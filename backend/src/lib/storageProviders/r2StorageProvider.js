import path from "node:path";
import {
  CopyObjectCommand,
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
  StorageOperationError,
} from "../storageErrors.js";
import { validateStorageKey } from "../storageKey.js";

export function createR2StorageProvider({ config, client, getSignedUrl = awsGetSignedUrl }) {
  const r2Client =
    client ??
    new S3Client({
      region: "auto",
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  const bucket = config.bucketName;

  return {
    name: "r2",
    capabilities: {
      directUpload: true,
      profileMediaWrite: true,
      signedRead: true,
      authenticatedRead: false,
    },
    validateKey: validateStorageKey,
    resolvePublicUrl(key) {
      return `${config.publicBaseUrl}/${validateStorageKey(key)}`;
    },
    async ensureReady() {
      await send("readiness check", new HeadObjectCommand({ Bucket: bucket, Key: "__healthcheck__" }), {
        missingIsReady: true,
      });
    },
    async exists(key) {
      try {
        await r2Client.send(
          new HeadObjectCommand({ Bucket: bucket, Key: validateStorageKey(key) }),
        );
        return true;
      } catch (error) {
        if (isMissing(error)) return false;
        throw sanitizeError("HEAD", error);
      }
    },
    async inspect(key) {
      const normalizedKey = validateStorageKey(key);
      const response = await send(
        "HEAD",
        new HeadObjectCommand({ Bucket: bucket, Key: normalizedKey }),
      );
      return {
        key: normalizedKey,
        extension: path.extname(normalizedKey).toLowerCase(),
        mimeType: response.ContentType ?? "application/octet-stream",
        sizeBytes: Number(response.ContentLength ?? 0),
        etag: response.ETag?.replace(/^"|"$/g, "") ?? null,
        checksum:
          response.ChecksumSHA256 ??
          response.ChecksumSHA1 ??
          response.ChecksumCRC32C ??
          response.ChecksumCRC32 ??
          null,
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
    async putObject(key, body, contentType = "application/octet-stream") {
      const normalizedKey = validateStorageKey(key);
      await send(
        "put",
        new PutObjectCommand({
          Bucket: bucket,
          Key: normalizedKey,
          Body: body,
          ContentType: contentType,
        }),
      );
      return { key: normalizedKey, contentType, sizeBytes: Buffer.byteLength(body) };
    },
    async promoteObject(sourceKey, destinationKey) {
      const normalizedSourceKey = validateStorageKey(sourceKey);
      const normalizedDestinationKey = validateStorageKey(destinationKey);
      await send(
        "promote",
        new CopyObjectCommand({
          Bucket: bucket,
          CopySource: `${bucket}/${encodeCopySourceKey(normalizedSourceKey)}`,
          Key: normalizedDestinationKey,
        }),
      );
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
    async deleteObject(key) {
      await send(
        "delete",
        new DeleteObjectCommand({ Bucket: bucket, Key: validateStorageKey(key) }),
        { missingIsReady: true },
      );
    },
    async listObjects(prefix, { maxKeys = 1000 } = {}) {
      const objects = [];
      let continuationToken;
      do {
        const response = await send(
          "list",
          new ListObjectsV2Command({
            Bucket: bucket,
            Prefix: prefix,
            MaxKeys: maxKeys,
            ...(continuationToken ? { ContinuationToken: continuationToken } : {}),
          }),
        );
        for (const item of response.Contents ?? []) {
          objects.push({ key: item.Key, size: item.Size ?? 0, lastModified: item.LastModified });
        }
        continuationToken = response.NextContinuationToken;
      } while (continuationToken);
      return objects;
    },
  };

  async function send(operation, command, options = {}) {
    try {
      return await r2Client.send(command);
    } catch (error) {
      if (isMissing(error)) {
        if (options.missingIsReady) return {};
        throw new MissingStorageObjectError(command.input.Key);
      }
      throw sanitizeError(operation, error);
    }
  }
}

function encodeCopySourceKey(key) {
  return key.split("/").map(encodeURIComponent).join("/");
}

function isMissing(error) {
  return (
    error?.name === "NotFound" ||
    error?.name === "NoSuchKey" ||
    error?.$metadata?.httpStatusCode === 404
  );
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
