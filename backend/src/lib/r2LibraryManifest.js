import { createHash } from "node:crypto";

import { scanStoragePrefix } from "./assetStorageInventory.js";
import { validateStorageKey } from "./storageKey.js";

export const R2_LIBRARY_MANIFEST_VERSION = 1;

const NAMESPACES = [
  ["public/previews/", { kind: "PREVIEW", role: "PREVIEW" }],
  ["models/", { kind: "MODEL", role: "CONTENT" }],
  ["images/", { kind: "IMAGE", role: "CONTENT" }],
  ["environments/", { kind: "HDR", role: "CONTENT" }],
  ["hdr/", { kind: "HDR", role: "CONTENT" }],
  ["products/", { kind: "OTHER", role: "CONTENT" }],
  ["public/", { kind: "OTHER", role: "PUBLIC_OTHER" }],
  ["uploads/", { kind: "OTHER", role: "STAGING" }],
  ["quarantine/", { kind: "OTHER", role: "QUARANTINE" }],
  ["avatars/", { kind: "OTHER", role: "PRIVATE_MEDIA" }],
  ["user-content/", { kind: "OTHER", role: "PRIVATE_MEDIA" }],
];

export const R2_LIBRARY_MANAGED_PREFIXES = Object.freeze([
  "models/",
  "images/",
  "environments/",
  "hdr/",
  "products/",
  "public/",
  "uploads/",
  "quarantine/",
  "avatars/",
  "user-content/",
]);

export function buildR2LibraryManifest({ generatedAt, objects } = {}) {
  const timestamp = normalizeTimestamp(generatedAt, "generatedAt");
  if (!Array.isArray(objects)) throw new TypeError("objects must be an array");

  const keys = new Set();
  const normalized = objects.map((item) => {
    const key = normalizeKey(item?.key);
    if (keys.has(key)) throw new TypeError(`duplicate object key: ${key}`);
    keys.add(key);
    const namespace = namespaceFor(key);
    return {
      key,
      sizeBytes: normalizeSize(item?.sizeBytes),
      sha256: normalizeSha256(item?.sha256),
      etag: normalizeRequiredString(item?.etag, "etag"),
      lastModified: normalizeTimestamp(item?.lastModified, "lastModified"),
      contentType: normalizeRequiredString(item?.contentType, "contentType"),
      metadata: normalizeMetadata(item?.metadata),
      httpMetadata: normalizeHttpMetadata(item?.httpMetadata),
      ...namespace,
    };
  }).sort((left, right) => left.key.localeCompare(right.key));

  const byHash = new Map();
  for (const item of normalized) {
    const group = byHash.get(item.sha256) ?? [];
    group.push(item);
    byHash.set(item.sha256, group);
  }
  const exactDuplicateGroups = [...byHash.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([sha256, group]) => ({
      sha256,
      sizeBytes: group[0].sizeBytes,
      keys: group.map((item) => item.key).sort(),
    }))
    .sort((left, right) => left.sha256.localeCompare(right.sha256));

  return {
    schemaVersion: R2_LIBRARY_MANIFEST_VERSION,
    generatedAt: timestamp,
    complete: true,
    objects: normalized,
    exactDuplicateGroups,
    summary: {
      objectCount: normalized.length,
      totalBytes: normalized.reduce((total, item) => total + item.sizeBytes, 0),
      uniqueContentCount: byHash.size,
    },
  };
}

export function computeR2LibraryManifestDigest(manifest) {
  return `sha256:${createHash("sha256").update(canonicalJson(manifest)).digest("hex")}`;
}

export async function collectR2LibrarySnapshot({
  provider,
  prefixes,
  generatedAt = new Date().toISOString(),
  maxObjectBytes,
  inventoryLimits = {},
} = {}) {
  if (typeof provider?.inspect !== "function" || typeof provider?.hashObject !== "function") {
    throw new TypeError("R2 library snapshot requires inspect and hash capabilities");
  }
  if (!Number.isSafeInteger(maxObjectBytes) || maxObjectBytes < 1) {
    throw new TypeError("maxObjectBytes must be a positive safe integer");
  }
  const requestedPrefixes = normalizePrefixes(prefixes);
  const listedObjects = [];
  for (const prefix of requestedPrefixes) {
    const inventory = await scanStoragePrefix({ provider, prefix, limits: inventoryLimits });
    if (!inventory.complete) {
      throw new Error(`R2 library inventory is incomplete for prefix ${prefix}: ${inventory.incompleteReason}`);
    }
    listedObjects.push(...inventory.objects);
  }

  const sourceKeys = new Set();
  const captured = [];
  for (const listed of listedObjects.sort((left, right) => left.key.localeCompare(right.key))) {
    if (sourceKeys.has(listed.key)) throw new Error(`duplicate listed object key: ${listed.key}`);
    sourceKeys.add(listed.key);
    const before = normalizeInspection(await provider.inspect(listed.key), listed);
    const hashed = await provider.hashObject(listed.key, {
      maxBytes: maxObjectBytes,
      expectedSizeBytes: before.sizeBytes,
    });
    if (hashed?.sizeBytes !== before.sizeBytes || !/^[a-f0-9]{64}$/.test(hashed?.sha256 ?? "")) {
      throw new Error(`object hash did not match inspected identity: ${listed.key}`);
    }
    let after;
    try {
      after = normalizeInspection(await provider.inspect(listed.key), listed);
    } catch (error) {
      if (error?.message?.includes("object inspection did not match listed identity")) {
        throw new Error(`object identity changed during hashing: ${listed.key}`);
      }
      throw error;
    }
    if (!sameInspectionIdentity(before, after)) {
      throw new Error(`object identity changed during hashing: ${listed.key}`);
    }
    captured.push({ ...after, sha256: hashed.sha256 });
  }

  const manifest = buildR2LibraryManifest({ generatedAt, objects: captured });
  return {
    complete: true,
    prefixes: requestedPrefixes,
    manifest,
    digest: computeR2LibraryManifestDigest(manifest),
  };
}

function normalizeKey(value) {
  try {
    return validateStorageKey(value);
  } catch {
    throw new TypeError("object key must be a safe storage key");
  }
}

function normalizePrefixes(prefixes) {
  if (!Array.isArray(prefixes) || prefixes.length === 0) {
    throw new TypeError("prefixes must be a non-empty array");
  }
  const normalized = prefixes.map((prefix) => {
    if (typeof prefix !== "string" || !prefix.endsWith("/")) {
      throw new TypeError("each prefix must be a managed namespace with a trailing slash");
    }
    const root = normalizeKey(prefix.slice(0, -1));
    const canonical = `${root}/`;
    if (!NAMESPACES.some(([namespace]) => namespace === canonical)) {
      throw new TypeError(`prefix is outside a managed namespace: ${canonical}`);
    }
    return canonical;
  });
  if (new Set(normalized).size !== normalized.length) throw new TypeError("prefixes must not repeat");
  return normalized.sort();
}

function normalizeInspection(raw, listed) {
  if (!raw || raw.key !== listed.key || raw.sizeBytes !== listed.size) {
    throw new Error(`object inspection did not match listed identity: ${listed.key}`);
  }
  return {
    key: listed.key,
    sizeBytes: raw.sizeBytes,
    etag: normalizeRequiredString(raw.etag, "etag"),
    lastModified: normalizeTimestamp(normalizeTimestampInput(raw.lastModified), "lastModified"),
    contentType: normalizeRequiredString(raw.contentType ?? raw.mimeType, "contentType"),
    metadata: normalizeMetadata(raw.metadata),
    httpMetadata: normalizeHttpMetadata({
      cacheControl: raw.cacheControl,
      contentDisposition: raw.contentDisposition,
      contentEncoding: raw.contentEncoding,
      contentLanguage: raw.contentLanguage,
      expires: raw.expires,
    }),
  };
}

function sameInspectionIdentity(left, right) {
  return left.key === right.key
    && left.sizeBytes === right.sizeBytes
    && left.etag === right.etag
    && left.lastModified === right.lastModified
    && left.contentType === right.contentType
    && canonicalJson(left.metadata) === canonicalJson(right.metadata)
    && canonicalJson(left.httpMetadata) === canonicalJson(right.httpMetadata);
}

function namespaceFor(key) {
  const match = NAMESPACES.find(([prefix]) => key.startsWith(prefix));
  if (!match) throw new TypeError(`object key is outside a managed namespace: ${key}`);
  return match[1];
}

function normalizeSize(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError("sizeBytes must be a non-negative safe integer");
  return value;
}

function normalizeSha256(value) {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) throw new TypeError("sha256 must be lowercase SHA-256 hex");
  return value;
}

function normalizeTimestamp(value, field) {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw new TypeError(`${field} must be an ISO timestamp`);
  return new Date(value).toISOString();
}

function normalizeTimestampInput(value) {
  return value instanceof Date ? value.toISOString() : value;
}

function normalizeRequiredString(value, field) {
  if (typeof value !== "string" || !value.trim() || value.length > 1024) throw new TypeError(`${field} must be a non-empty string`);
  return value.trim();
}

function normalizeMetadata(value) {
  if (value == null) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("metadata must be an object");
  return Object.fromEntries(Object.entries(value)
    .map(([key, entry]) => [normalizeRequiredString(key, "metadata key"), normalizeRequiredString(entry, "metadata value")])
    .sort(([left], [right]) => left.localeCompare(right)));
}

function normalizeHttpMetadata(value) {
  if (value == null) {
    return {
      cacheControl: null,
      contentDisposition: null,
      contentEncoding: null,
      contentLanguage: null,
      expires: null,
    };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("httpMetadata must be an object");
  }
  return {
    cacheControl: normalizeOptionalHeader(value.cacheControl, "cacheControl"),
    contentDisposition: normalizeOptionalHeader(value.contentDisposition, "contentDisposition"),
    contentEncoding: normalizeOptionalHeader(value.contentEncoding, "contentEncoding"),
    contentLanguage: normalizeOptionalHeader(value.contentLanguage, "contentLanguage"),
    expires: value.expires == null ? null : normalizeTimestamp(value.expires, "expires"),
  };
}

function normalizeOptionalHeader(value, field) {
  if (value == null) return null;
  return normalizeRequiredString(value, field);
}

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
