import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  StorageObjectGenerationChangedError,
  StorageOperationError,
} from "./storageErrors.js";

export async function streamToFileWithSha256(
  readable,
  destinationPath,
  { maxBytes, expectedSizeBytes = null, signal } = {},
) {
  const limit = normalizePositiveInteger(maxBytes, "bounded stream");
  const expected = expectedSizeBytes === null
    ? null
    : normalizeNonNegativeInteger(expectedSizeBytes, "bounded stream");
  if (!readable || typeof destinationPath !== "string" || !destinationPath.trim()) {
    throw new StorageOperationError("bounded stream");
  }
  if (expected !== null && expected > limit) {
    throw new StorageOperationError("bounded stream");
  }

  await mkdir(path.dirname(destinationPath), { recursive: true });
  const hash = createHash("sha256");
  let sizeBytes = 0;
  const meter = new Transform({
    transform(chunk, _encoding, callback) {
      const buffer = Buffer.from(chunk);
      sizeBytes += buffer.length;
      if (sizeBytes > limit) {
        callback(new StorageOperationError("bounded stream"));
        return;
      }
      hash.update(buffer);
      callback(null, buffer);
    },
  });

  try {
    await pipeline(readable, meter, createWriteStream(destinationPath, { flags: "wx" }), { signal });
    if (expected !== null && sizeBytes !== expected) {
      throw new StorageObjectGenerationChangedError("streamed object");
    }
    return { sizeBytes, sha256: hash.digest("hex") };
  } catch (error) {
    await rm(destinationPath, { force: true }).catch(() => {});
    if (error instanceof StorageOperationError || error instanceof StorageObjectGenerationChangedError) {
      throw error;
    }
    throw new StorageOperationError("bounded stream");
  }
}

export async function streamToSha256(
  readable,
  { maxBytes, expectedSizeBytes = null, signal } = {},
) {
  const limit = normalizePositiveInteger(maxBytes, "bounded hash");
  const expected = expectedSizeBytes === null
    ? null
    : normalizeNonNegativeInteger(expectedSizeBytes, "bounded hash");
  if (!readable || expected !== null && expected > limit) {
    throw new StorageOperationError("bounded hash");
  }
  const hash = createHash("sha256");
  let sizeBytes = 0;
  try {
    for await (const chunk of readable) {
      signal?.throwIfAborted();
      const buffer = Buffer.from(chunk);
      sizeBytes += buffer.length;
      if (sizeBytes > limit) {
        readable.destroy?.();
        throw new StorageOperationError("bounded hash");
      }
      hash.update(buffer);
    }
    if (expected !== null && sizeBytes !== expected) {
      throw new StorageObjectGenerationChangedError("streamed object");
    }
    return { sizeBytes, sha256: hash.digest("hex") };
  } catch (error) {
    if (error instanceof StorageOperationError || error instanceof StorageObjectGenerationChangedError) {
      throw error;
    }
    throw new StorageOperationError("bounded hash");
  }
}

function normalizePositiveInteger(value, operation) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw new StorageOperationError(operation);
  return parsed;
}

function normalizeNonNegativeInteger(value, operation) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new StorageOperationError(operation);
  return parsed;
}
