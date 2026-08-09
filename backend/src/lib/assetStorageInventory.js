import { StorageOperationError } from "./storageErrors.js";
import { validateStorageKey } from "./storageKey.js";

const DEFAULT_LIMITS = Object.freeze({
  maxObjects: 10_000,
  maxPages: 100,
  maxBytes: 100 * 1024 * 1024 * 1024,
  maxElapsedMs: 30_000,
  pageSize: 1_000,
});

const HARD_LIMITS = Object.freeze({
  maxObjects: 100_000,
  maxPages: 1_000,
  maxBytes: 1024 * 1024 * 1024 * 1024,
  maxElapsedMs: 300_000,
  pageSize: 1_000,
});

export async function scanStoragePrefix({
  provider,
  prefix,
  cursor = null,
  limits = {},
  now = Date.now,
} = {}) {
  if (typeof provider?.listObjectsPage !== "function") {
    throw new StorageOperationError("bounded listing capability");
  }
  const normalizedPrefix = normalizePrefix(prefix);
  const bounded = normalizeLimits(limits);
  const startedAt = now();
  const initialCursor = normalizeCursor(cursor);
  let nextCursor = initialCursor;
  let pages = 0;
  let totalBytes = 0;
  const objects = [];
  const seenKeys = new Set();

  while (true) {
    if (now() - startedAt >= bounded.maxElapsedMs) {
      return result("TIME_LIMIT", nextCursor);
    }
    const remainingObjects = bounded.maxObjects - objects.length;
    if (remainingObjects <= 0) return result("OBJECT_LIMIT", nextCursor);
    if (pages >= bounded.maxPages) return result("PAGE_LIMIT", nextCursor);

    const pageCursor = nextCursor;
    const page = await provider.listObjectsPage(normalizedPrefix, {
      cursor: pageCursor,
      maxKeys: Math.min(bounded.pageSize, remainingObjects),
    });
    pages += 1;
    const pageObjects = normalizePageObjects(page?.objects, normalizedPrefix, seenKeys);
    const pageBytes = pageObjects.reduce((sum, object) => sum + object.size, 0);
    if (totalBytes + pageBytes > bounded.maxBytes) {
      return result("BYTE_LIMIT", pageCursor);
    }
    objects.push(...pageObjects);
    totalBytes += pageBytes;

    nextCursor = normalizeCursor(page?.nextCursor);
    if (page?.complete === true) return result(null, null, true);
    if (!nextCursor) return result("PROVIDER_CURSOR_MISSING", null);
    if (objects.length >= bounded.maxObjects) return result("OBJECT_LIMIT", nextCursor);
    if (pages >= bounded.maxPages) return result("PAGE_LIMIT", nextCursor);
    if (now() - startedAt >= bounded.maxElapsedMs) return result("TIME_LIMIT", nextCursor);
  }

  function result(incompleteReason, resumeCursor, complete = false) {
    return {
      prefix: normalizedPrefix,
      complete,
      incompleteReason,
      nextCursor: resumeCursor,
      pages,
      totalBytes,
      elapsedMs: Math.max(0, now() - startedAt),
      objects: [...objects].sort((left, right) => left.key.localeCompare(right.key)),
      limits: bounded,
    };
  }
}

function normalizePrefix(prefix) {
  if (typeof prefix !== "string" || !prefix.trim()) throw new TypeError("prefix must be a safe relative path");
  const trimmed = prefix.trim();
  const trailingSlash = trimmed.endsWith("/");
  let normalized;
  try {
    normalized = validateStorageKey(trimmed.replace(/\/+$/, ""));
  } catch {
    throw new TypeError("prefix must be a safe relative path");
  }
  return trailingSlash ? `${normalized}/` : normalized;
}

function normalizeLimits(input) {
  const source = input && typeof input === "object" ? input : {};
  return Object.freeze({
    maxObjects: boundedInteger("maxObjects", source.maxObjects, DEFAULT_LIMITS.maxObjects, HARD_LIMITS.maxObjects),
    maxPages: boundedInteger("maxPages", source.maxPages, DEFAULT_LIMITS.maxPages, HARD_LIMITS.maxPages),
    maxBytes: boundedInteger("maxBytes", source.maxBytes, DEFAULT_LIMITS.maxBytes, HARD_LIMITS.maxBytes),
    maxElapsedMs: boundedInteger("maxElapsedMs", source.maxElapsedMs, DEFAULT_LIMITS.maxElapsedMs, HARD_LIMITS.maxElapsedMs),
    pageSize: boundedInteger("pageSize", source.pageSize, DEFAULT_LIMITS.pageSize, HARD_LIMITS.pageSize),
  });
}

function boundedInteger(name, value, fallback, maximum) {
  const parsed = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new TypeError(`${name} must be an integer from 1 to ${maximum}`);
  }
  return parsed;
}

function normalizeCursor(cursor) {
  if (cursor === null || cursor === undefined || cursor === "") return null;
  if (typeof cursor !== "string" || cursor.length > 4096) {
    throw new TypeError("cursor must be an opaque string of at most 4096 characters");
  }
  return cursor;
}

function normalizePageObjects(rawObjects, prefix, seenKeys) {
  if (!Array.isArray(rawObjects)) throw new StorageOperationError("inventory page shape");
  return rawObjects.map((raw) => {
    let key;
    try {
      key = validateStorageKey(raw?.key);
    } catch {
      throw new StorageOperationError("inventory object key");
    }
    if (!key.startsWith(prefix) || seenKeys.has(key)) {
      throw new StorageOperationError("inventory object identity");
    }
    const size = Number(raw?.size ?? 0);
    if (!Number.isSafeInteger(size) || size < 0) {
      throw new StorageOperationError("inventory object size");
    }
    seenKeys.add(key);
    return { key, size, lastModified: raw?.lastModified ?? null };
  });
}
