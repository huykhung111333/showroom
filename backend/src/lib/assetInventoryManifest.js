import {
  ASSET_REFERENCE_SHAPE_MATRIX_VERSION,
  assetReferenceInclude,
  buildExtraAssetReferenceMap,
  collectAssetReferenceEntries,
} from "./assetService.js";
import { scanStoragePrefix } from "./assetStorageInventory.js";

export const ASSET_INVENTORY_MANIFEST_VERSION = 1;
const MAX_DATABASE_ROWS = 10_000;
const EXACT_INSPECTION_CONCURRENCY = 8;
const PUBLIC_PROBE_TIMEOUT_MS = 8_000;
const PRIVATE_INSPECTION_TIMEOUT_MS = 8_000;
const MAX_CAPABILITIES_PER_SESSION = 100;
const MAX_REFERENCE_FANOUT_PER_RELATION = 1_000;
const MAX_REFERENCE_JSON_BYTES = 50 * 1024 * 1024;
const MAX_REFERENCE_JSON_ROW_BYTES = 1024 * 1024;

export async function buildAssetInventoryManifest({
  client,
  storage,
  referenceMap,
  generatedAt = new Date(),
  inventoryLimits = {},
  publicFetch = globalThis.fetch,
  runtimeBindings = null,
  approvedRuntimeBindings = null,
  expectedEnvironment = null,
} = {}) {
  if (!client?.asset || typeof storage?.inspect !== "function") {
    throw new TypeError("Asset inventory requires Prisma and storage providers");
  }

  const blockers = [];
  const privateInspectionTimeoutMs = normalizePrivateInspectionTimeout(
    inventoryLimits.privateInspectionTimeoutMs,
  );
  if (!validRuntimeBindings(runtimeBindings)) blockers.push({ code: "RUNTIME_BINDINGS_UNAVAILABLE" });
  const effectiveApprovedBindings = approvedRuntimeBindings
    ?? (expectedEnvironment === "local" ? runtimeBindings : null);
  if (!validRuntimeBindings(effectiveApprovedBindings)
    || !sameRuntimeBindings(runtimeBindings, effectiveApprovedBindings)) {
    blockers.push({ code: "RUNTIME_BINDING_APPROVAL_MISMATCH" });
  }
  if (expectedEnvironment && runtimeBindings?.environment !== expectedEnvironment) {
    blockers.push({ code: "RUNTIME_ENVIRONMENT_MISMATCH" });
  }
  const assetRows = await client.asset.findMany({
    include: boundedReferenceInclude(),
    orderBy: { id: "asc" },
    take: MAX_DATABASE_ROWS + 1,
  });
  if (assetRows.length > MAX_DATABASE_ROWS) blockers.push({ code: "ASSET_ROW_LIMIT_EXCEEDED" });
  const assets = assetRows.slice(0, MAX_DATABASE_ROWS);
  if (assets.some(hasReferenceFanoutOverflow)) blockers.push({ code: "ASSET_REFERENCE_FANOUT_LIMIT_EXCEEDED" });
  const assetIds = assets.map((asset) => asset.id);
  let liveReferenceMap = referenceMap;
  if (!liveReferenceMap) {
    try {
      liveReferenceMap = await buildExtraAssetReferenceMap(client, {
        maxRows: MAX_DATABASE_ROWS,
        maxJsonBytes: MAX_REFERENCE_JSON_BYTES,
        maxJsonRowBytes: MAX_REFERENCE_JSON_ROW_BYTES,
      });
    } catch {
      blockers.push({ code: "REFERENCE_SCAN_INCOMPLETE" });
      liveReferenceMap = new Map();
    }
  }
  const [previewJobs, uploadSessionResult, uploadInventory, quarantineInventory] = await Promise.all([
    assetIds.length > 0
      ? loadBoundedRows(client.assetPreviewJob, {
          where: { OR: [{ sourceAssetId: { in: assetIds } }, { outputImageAssetId: { in: assetIds } }] },
          select: {
            id: true,
            sourceAssetId: true,
            outputImageAssetId: true,
            status: true,
            purpose: true,
            requestedAt: true,
            startedAt: true,
            completedAt: true,
          },
          orderBy: { id: "asc" },
        }, blockers, "PREVIEW_JOB_ROW_LIMIT_EXCEEDED")
      : [],
    loadUploadSessions(client),
    scanStoragePrefix({ storage, provider: storage, prefix: "uploads/", limits: inventoryLimits.uploads }),
    scanStoragePrefix({ storage, provider: storage, prefix: "quarantine/", limits: inventoryLimits.quarantine }),
  ]);
  const uploadSessions = uploadSessionResult.sessions;
  const uploadSessionIds = uploadSessions.map((session) => session.id);
  const auditTargets = [
    ...(assetIds.length > 0 ? [{ targetType: "Asset", targetId: { in: assetIds } }] : []),
    ...(uploadSessionIds.length > 0
      ? [{ targetType: "AssetUploadSession", targetId: { in: uploadSessionIds } }]
      : []),
  ];
  const auditEvents = auditTargets.length > 0
    ? await loadBoundedRows(client.auditEvent, {
        where: { OR: auditTargets },
        select: {
          id: true,
          action: true,
          targetType: true,
          targetId: true,
          success: true,
          requestId: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }, blockers, "AUDIT_EVENT_ROW_LIMIT_EXCEEDED")
    : [];
  if (uploadSessionResult.schemaUnavailable) {
    blockers.push({ code: "UPLOAD_SESSION_SCHEMA_UNAVAILABLE" });
  }
  if (uploadSessionResult.limitExceeded) {
    blockers.push({ code: "UPLOAD_SESSION_ROW_LIMIT_EXCEEDED" });
  }
  if (!uploadInventory.complete) {
    blockers.push({ code: "UPLOAD_INVENTORY_INCOMPLETE", reason: uploadInventory.incompleteReason });
  }
  if (!quarantineInventory.complete) {
    blockers.push({ code: "QUARANTINE_INVENTORY_INCOMPLETE", reason: quarantineInventory.incompleteReason });
  }

  const storedUploadLocators = new Map(assets.map((asset) => [
    asset.id,
    storedUploadLocator(asset.metadata, storage),
  ]));
  for (const [assetId, locator] of storedUploadLocators) {
    if (locator.state === "INVALID") blockers.push({ code: "STORED_UPLOAD_KEY_INVALID", assetId });
  }

  const finalObjects = await mapWithConcurrency(assets, EXACT_INSPECTION_CONCURRENCY, async (asset) => {
    const result = await inspectExactObject(storage, asset.key, privateInspectionTimeoutMs);
    if (result.state === "UNKNOWN") blockers.push({ code: "FINAL_OBJECT_UNKNOWN", assetId: asset.id });
    return { assetId: asset.id, key: asset.key, ...result };
  });
  const uploadSessionFinalObjects = await mapWithConcurrency(uploadSessions, EXACT_INSPECTION_CONCURRENCY, async (session) => {
    const result = await inspectExactObject(storage, session.finalKey, privateInspectionTimeoutMs);
    if (result.state === "UNKNOWN") {
      blockers.push({ code: "UPLOAD_SESSION_FINAL_OBJECT_UNKNOWN", uploadSessionId: session.id });
    }
    return {
      uploadSessionId: session.id,
      assetId: session.assetId ?? null,
      key: session.finalKey,
      ...result,
    };
  });

  const usageProjection = await loadUsageProjection(client, blockers);
  const usageReconciliation = reconcileUsageProjection(assets, liveReferenceMap, usageProjection);
  if (!usageReconciliation.complete) blockers.push({ code: "ASSET_USAGE_RECONCILIATION_MISMATCH" });

  const livePublicEvidence = await mapWithConcurrency(assets, EXACT_INSPECTION_CONCURRENCY, (asset) =>
    probePublicObject(asset, storage, publicFetch));
  if (livePublicEvidence.some((item) => item.state === "UNKNOWN")) {
    blockers.push({ code: "LIVE_PUBLIC_EVIDENCE_INCOMPLETE" });
  }
  const publicConsistency = assets.map((asset) => classifyPublicConsistency(
    asset,
    finalObjects.find((item) => item.assetId === asset.id),
    livePublicEvidence.find((item) => item.assetId === asset.id),
  ));
  if (publicConsistency.some((item) => !item.consistent)) {
    blockers.push({ code: "PUBLIC_PRIVATE_EVIDENCE_CONFLICT" });
  }

  const assetIdSet = new Set(assetIds);
  const uploadSessionByStagingKey = new Map(uploadSessions.map((session) => [session.stagingKey, session]));
  const stagingByKey = new Map();
  for (const object of uploadInventory.objects) {
    const parsedAssetId = parseUploadAssetId(object.key);
    const uploadSession = uploadSessionByStagingKey.get(object.key) ?? null;
    stagingByKey.set(object.key, {
      key: object.key,
      assetId: uploadSession?.assetId ?? (assetIdSet.has(parsedAssetId) ? parsedAssetId : null),
      uploadSessionId: uploadSession?.id ?? null,
      parsedAssetId,
      state: "PRESENT",
      sizeBytes: object.size,
      lastModified: iso(object.lastModified),
      etag: null,
      checksum: null,
      sources: ["GLOBAL_LIST"],
    });
  }

  for (const session of uploadSessions) {
    let safeSessionStagingKey = null;
    try {
      safeSessionStagingKey = storage.validateKey(session.stagingKey);
      if (safeSessionStagingKey !== session.stagingKey || !safeSessionStagingKey.startsWith("uploads/")) throw new Error("invalid staging key");
    } catch {
      blockers.push({ code: "UPLOAD_SESSION_STAGING_KEY_INVALID", uploadSessionId: session.id });
      continue;
    }
    const existing = stagingByKey.get(safeSessionStagingKey);
    if (existing) {
      existing.uploadSessionId = session.id;
      existing.assetId ??= session.assetId ?? null;
      existing.sources.push("UPLOAD_SESSION");
      continue;
    }
    const result = uploadInventory.complete
      ? { state: "MISSING", sizeBytes: null, mimeType: null, etag: null, checksum: null }
      : await inspectExactObject(storage, safeSessionStagingKey, privateInspectionTimeoutMs);
    if (result.state === "UNKNOWN") blockers.push({ code: "STAGING_OBJECT_UNKNOWN", uploadSessionId: session.id });
    stagingByKey.set(safeSessionStagingKey, {
      key: safeSessionStagingKey,
      assetId: session.assetId ?? null,
      uploadSessionId: session.id,
      parsedAssetId: null,
      ...result,
      lastModified: null,
      sources: ["UPLOAD_SESSION"],
    });
  }

  for (const asset of assets) {
    const storedUploadKey = storedUploadLocators.get(asset.id).key;
    if (!storedUploadKey) continue;
    const existing = stagingByKey.get(storedUploadKey);
    if (existing) {
      existing.sources.push("STORED_METADATA");
      continue;
    }
    const result = uploadInventory.complete
      ? { state: "MISSING", sizeBytes: null, mimeType: null, etag: null, checksum: null }
      : await inspectExactObject(storage, storedUploadKey, privateInspectionTimeoutMs);
    if (result.state === "UNKNOWN") blockers.push({ code: "STAGING_OBJECT_UNKNOWN", assetId: asset.id });
    stagingByKey.set(storedUploadKey, {
      key: storedUploadKey,
      assetId: asset.id,
      uploadSessionId: null,
      parsedAssetId: parseUploadAssetId(storedUploadKey),
      ...result,
      lastModified: null,
      sources: ["STORED_METADATA"],
    });
  }

  const exactStagingObjects = await mapWithConcurrency(
    [...stagingByKey.values()],
    EXACT_INSPECTION_CONCURRENCY,
    async (object) => {
      if (object.state !== "PRESENT") return object;
      const exact = await inspectExactObject(storage, object.key, privateInspectionTimeoutMs);
      if (exact.state !== "PRESENT" || exact.sizeBytes !== object.sizeBytes) {
        blockers.push({ code: "STAGING_OBJECT_CHANGED_DURING_SCAN", key: object.key });
      }
      if (exact.state === "PRESENT" && !exact.etag && !exact.checksum) {
        blockers.push({ code: "STAGING_OBJECT_IDENTITY_UNAVAILABLE", key: object.key });
      }
      return {
        ...object,
        ...exact,
        lastModified: exact.lastModified ?? object.lastModified,
      };
    },
  );
  const stagingObjects = exactStagingObjects
    .map((object) => ({ ...object, sources: [...object.sources].sort() }))
    .sort((left, right) => left.key.localeCompare(right.key));
  const rowlessStagingObjects = stagingObjects.filter((object) => object.assetId === null && object.uploadSessionId === null);

  return {
    schemaVersion: ASSET_INVENTORY_MANIFEST_VERSION,
    referenceMatrixVersion: ASSET_REFERENCE_SHAPE_MATRIX_VERSION,
    generatedAt: iso(generatedAt),
    runtimeBindings,
    complete: blockers.length === 0,
    blockers: sortBlockers(blockers),
    inventories: {
      uploads: summarizeInventory(uploadInventory),
      quarantine: summarizeInventory(quarantineInventory),
    },
    sections: {
      assets: assets.map((asset) => ({
        id: asset.id,
        key: asset.key,
        kind: asset.kind,
        status: asset.status,
        organizationId: asset.organizationId ?? null,
        createdByUserId: asset.createdByUserId ?? null,
        createdAt: iso(asset.createdAt),
        updatedAt: iso(asset.updatedAt),
        lastValidatedAt: iso(asset.lastValidatedAt),
        uploadState: safeUploadState(asset.metadata),
        storedUploadKey: storedUploadLocators.get(asset.id).key,
        storedUploadKeyState: storedUploadLocators.get(asset.id).state,
      })),
      references: assets.map((asset) => ({
        assetId: asset.id,
        references: collectAssetReferenceEntries(asset, liveReferenceMap)
          .map((reference) => ({ type: reference.type, id: reference.id }))
          .sort((left, right) => left.type.localeCompare(right.type) || left.id.localeCompare(right.id)),
      })),
      finalObjects: finalObjects.sort((left, right) => left.assetId.localeCompare(right.assetId)),
      stagingObjects,
      rowlessStagingObjects,
      previewJobs: previewJobs.map((job) => ({
        id: job.id,
        sourceAssetId: job.sourceAssetId,
        outputImageAssetId: job.outputImageAssetId ?? null,
        status: job.status,
        purpose: job.purpose,
        requestedAt: iso(job.requestedAt),
        startedAt: iso(job.startedAt),
        completedAt: iso(job.completedAt),
      })),
      uploadSessions: uploadSessions.map((session) => ({
        id: session.id,
        status: session.status,
        assetId: session.assetId ?? null,
        kind: session.kind,
        finalKey: session.finalKey,
        stagingKey: session.stagingKey,
        expiresAt: iso(session.expiresAt),
        capabilityExpiresAt: iso(session.capabilityExpiresAt),
        capabilityGeneration: session.capabilityGeneration ?? 0,
        capabilities: (session.capabilities ?? []).map((capability) => ({
          generation: capability.generation,
          issuedAt: iso(capability.issuedAt),
          expiresAt: iso(capability.expiresAt),
          lastErrorCode: safeErrorCodeValue(capability.lastErrorCode),
        })),
        validationClaimed: Boolean(session.validationToken),
        startedValidatingAt: iso(session.startedValidatingAt),
        completedAt: iso(session.completedAt),
        cancelledAt: iso(session.cancelledAt),
        expiredAt: iso(session.expiredAt),
        cleanupHold: session.cleanupHold === true,
        recoveryRequired: session.recoveryRequired === true,
        cleanupClaimed: Boolean(session.cleanupClaimToken),
        cleanupClaimedAt: iso(session.cleanupClaimedAt),
        stagingAbsentAt: iso(session.stagingAbsentAt),
        resurrectionCheckDueAt: iso(session.resurrectionCheckDueAt),
        resurrectionCheckedAt: iso(session.resurrectionCheckedAt),
        lastErrorCode: safeErrorCodeValue(session.lastErrorCode),
        createdAt: iso(session.createdAt),
        updatedAt: iso(session.updatedAt),
      })),
      uploadSessionFinalObjects: uploadSessionFinalObjects
        .sort((left, right) => left.uploadSessionId.localeCompare(right.uploadSessionId)),
      quarantineObjects: quarantineInventory.objects
        .map((object) => ({
          key: object.key,
          sizeBytes: object.size,
          lastModified: iso(object.lastModified),
        }))
        .sort((left, right) => left.key.localeCompare(right.key)),
      publicEvidence: assets.map((asset) => ({
        assetId: asset.id,
        cached: {
          availability: asset.publicAvailability,
          lastVerifiedAt: iso(asset.lastPublicVerifiedAt),
          etag: asset.publicEtag ?? null,
          errorCode: safeErrorCode(asset.publicVerificationError),
        },
        live: livePublicEvidence.find((item) => item.assetId === asset.id),
      })),
      publicConsistency,
      usageReconciliation,
      assetUsageRows: usageProjection ?? [],
      auditEvidence: auditEvents.map((event) => ({
        id: event.id,
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        success: event.success,
        requestId: event.requestId,
        createdAt: iso(event.createdAt),
      })),
    },
  };
}

async function loadUploadSessions(client) {
  if (typeof client.assetUploadSession?.findMany !== "function") {
    return { sessions: [], schemaUnavailable: true, limitExceeded: false };
  }
  try {
    const sessions = await client.assetUploadSession.findMany({
      select: {
        id: true,
        status: true,
        assetId: true,
        finalKey: true,
        stagingKey: true,
        kind: true,
        expiresAt: true,
        capabilityExpiresAt: true,
        capabilityGeneration: true,
        capabilities: {
          select: {
            generation: true,
            issuedAt: true,
            expiresAt: true,
            lastErrorCode: true,
          },
          orderBy: { generation: "asc" },
          take: MAX_CAPABILITIES_PER_SESSION + 1,
        },
        startedValidatingAt: true,
        validationToken: true,
        completedAt: true,
        cancelledAt: true,
        expiredAt: true,
        cleanupHold: true,
        recoveryRequired: true,
        cleanupClaimToken: true,
        cleanupClaimedAt: true,
        stagingAbsentAt: true,
        resurrectionCheckDueAt: true,
        resurrectionCheckedAt: true,
        lastErrorCode: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { id: "asc" },
      take: MAX_DATABASE_ROWS + 1,
    });
    const limitedSessions = sessions.slice(0, MAX_DATABASE_ROWS);
    const capabilityLimitExceeded = limitedSessions.some(
      (session) => (session.capabilities?.length ?? 0) > MAX_CAPABILITIES_PER_SESSION,
    );
    for (const session of limitedSessions) {
      session.capabilities = (session.capabilities ?? []).slice(0, MAX_CAPABILITIES_PER_SESSION);
    }
    return {
      sessions: limitedSessions,
      schemaUnavailable: false,
      limitExceeded: sessions.length > MAX_DATABASE_ROWS || capabilityLimitExceeded,
    };
  } catch (error) {
    if (error?.code === "P2021" || error?.code === "P2022") {
      return { sessions: [], schemaUnavailable: true, limitExceeded: false };
    }
    throw error;
  }
}

async function inspectExactObject(storage, key, timeoutMs = PRIVATE_INSPECTION_TIMEOUT_MS) {
  try {
    if (typeof storage.validateKey === "function" && storage.validateKey(key) !== key) {
      throw new Error("Storage key normalization changed exact identity");
    }
    const details = await withTimeout(
      (signal) => storage.inspect(key, { signal }),
      timeoutMs,
    );
    return {
      state: "PRESENT",
      sizeBytes: Number(details.sizeBytes ?? 0),
      mimeType: details.mimeType ?? null,
      etag: details.etag ?? null,
      checksum: details.checksum ?? null,
      lastModified: iso(details.lastModified),
    };
  } catch (error) {
    if (error?.code === "STORAGE_OBJECT_MISSING") {
      return { state: "MISSING", sizeBytes: null, mimeType: null, etag: null, checksum: null, lastModified: null };
    }
    return { state: "UNKNOWN", sizeBytes: null, mimeType: null, etag: null, checksum: null, lastModified: null };
  }
}

function storedUploadLocator(metadata, storage) {
  const key = metadata?.upload?.uploadKey;
  if (key === undefined || key === null) return { key: null, state: "NONE" };
  if (typeof key !== "string" || !key.startsWith("uploads/")) return { key: null, state: "INVALID" };
  try {
    const normalized = typeof storage.validateKey === "function" ? storage.validateKey(key) : key;
    return normalized === key ? { key, state: "VALID" } : { key: null, state: "INVALID" };
  } catch {
    return { key: null, state: "INVALID" };
  }
}

function safeUploadState(metadata) {
  const state = metadata?.upload?.state;
  return typeof state === "string" && /^[A-Z_]{1,32}$/.test(state) ? state : null;
}

function parseUploadAssetId(key) {
  const parts = typeof key === "string" ? key.split("/") : [];
  return parts[0] === "uploads" && parts.length >= 3 ? parts[1] : null;
}

function summarizeInventory(inventory) {
  return {
    prefix: inventory.prefix,
    complete: inventory.complete,
    incompleteReason: inventory.incompleteReason,
    nextCursor: inventory.nextCursor,
    pages: inventory.pages,
    objectCount: inventory.objects.length,
    totalBytes: inventory.totalBytes,
    elapsedMs: inventory.elapsedMs,
    limits: inventory.limits,
  };
}

function safeErrorCode(error) {
  const code = error && typeof error === "object" ? error.code : null;
  return typeof code === "string" && /^[A-Z0-9_:-]{1,80}$/.test(code) ? code : null;
}

function safeErrorCodeValue(code) {
  return typeof code === "string" && /^[A-Z0-9_:-]{1,80}$/.test(code) ? code : null;
}

function iso(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function loadBoundedRows(delegate, query, blockers, blockerCode) {
  if (typeof delegate?.findMany !== "function") {
    blockers.push({ code: blockerCode });
    return [];
  }
  const rows = await delegate.findMany({ ...query, take: MAX_DATABASE_ROWS + 1 });
  if (rows.length > MAX_DATABASE_ROWS) blockers.push({ code: blockerCode });
  return rows.slice(0, MAX_DATABASE_ROWS);
}

async function loadUsageProjection(client, blockers) {
  if (typeof client.assetUsage?.findMany !== "function") {
    blockers.push({ code: "ASSET_USAGE_SCHEMA_UNAVAILABLE" });
    return null;
  }
  return loadBoundedRows(client.assetUsage, {
    select: { assetId: true, refType: true, refId: true },
    orderBy: [{ assetId: "asc" }, { refType: "asc" }, { refId: "asc" }],
  }, blockers, "ASSET_USAGE_ROW_LIMIT_EXCEEDED");
}

function reconcileUsageProjection(assets, referenceMap, projectedRows) {
  if (!Array.isArray(projectedRows)) {
    return { complete: false, expectedCount: null, projectedCount: null, missing: [], stale: [] };
  }
  const expected = new Set();
  for (const asset of assets) {
    for (const reference of collectAssetReferenceEntries(asset, referenceMap)) {
      expected.add(`${asset.id}\u0000${reference.type}\u0000${reference.id}`);
    }
  }
  const projected = new Set(projectedRows.map((row) => `${row.assetId}\u0000${row.refType}\u0000${row.refId}`));
  const missing = [...expected].filter((identity) => !projected.has(identity)).sort();
  const stale = [...projected].filter((identity) => !expected.has(identity)).sort();
  return {
    complete: missing.length === 0 && stale.length === 0 && projected.size === projectedRows.length,
    expectedCount: expected.size,
    projectedCount: projectedRows.length,
    missing,
    stale,
  };
}

async function probePublicObject(asset, storage, publicFetch) {
  const unknown = (errorCode) => ({ assetId: asset.id, state: "UNKNOWN", headStatus: null, rangeStatus: null, sizeBytes: null, etag: null, errorCode });
  if (typeof storage.resolvePublicUrl !== "function" || typeof publicFetch !== "function") {
    return unknown("PUBLIC_PROBE_UNAVAILABLE");
  }
  let url;
  try {
    url = new URL(storage.resolvePublicUrl(asset.key));
    if (url.protocol !== "https:" && url.hostname !== "localhost") return unknown("PUBLIC_URL_UNSAFE");
  } catch {
    return unknown("PUBLIC_URL_INVALID");
  }
  try {
    const head = await publicFetch(url, {
      method: "HEAD",
      redirect: "error",
      signal: AbortSignal.timeout(PUBLIC_PROBE_TIMEOUT_MS),
    });
    if (head.status === 404) {
      return { assetId: asset.id, state: "MISSING", headStatus: 404, rangeStatus: null, sizeBytes: null, etag: null, errorCode: null };
    }
    if (!head.ok) return unknown(`PUBLIC_HEAD_${head.status}`);
    const range = await publicFetch(url, {
      method: "GET",
      headers: { Range: "bytes=0-0" },
      redirect: "error",
      signal: AbortSignal.timeout(PUBLIC_PROBE_TIMEOUT_MS),
    });
    await range.body?.cancel().catch(() => {});
    if (![200, 206].includes(range.status)) return unknown(`PUBLIC_RANGE_${range.status}`);
    const headLength = parseNonNegativeInteger(head.headers.get("content-length"));
    const rangeLength = parseContentRangeLength(range.headers.get("content-range"));
    if (headLength !== null && rangeLength !== null && headLength !== rangeLength) {
      return unknown("PUBLIC_LENGTH_CONFLICT");
    }
    return {
      assetId: asset.id,
      state: "PRESENT",
      headStatus: head.status,
      rangeStatus: range.status,
      sizeBytes: headLength ?? rangeLength,
      etag: normalizeEtag(head.headers.get("etag")),
      errorCode: null,
    };
  } catch {
    return unknown("PUBLIC_PROBE_FAILED");
  }
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

function sortBlockers(blockers) {
  return [...blockers].sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
}

export function classifyPublicConsistency(asset, privateObject, publicObject) {
  const privateState = privateObject?.state ?? "UNKNOWN";
  const publicState = publicObject?.state ?? "UNKNOWN";
  const cacheMatches = asset.publicAvailability === "UNKNOWN"
    || (asset.publicAvailability === "AVAILABLE" && publicState === "PRESENT")
    || (asset.publicAvailability === "UNAVAILABLE" && publicState === "MISSING");
  const originMatches = privateState === publicState
    && ["PRESENT", "MISSING"].includes(privateState);
  const identityMatches = privateState === "MISSING"
    ? true
    : privateState === "PRESENT"
      && Number.isSafeInteger(privateObject?.sizeBytes)
      && privateObject.sizeBytes === publicObject?.sizeBytes
      && Boolean(privateObject?.etag)
      && normalizeEtag(privateObject.etag) === normalizeEtag(publicObject?.etag);
  const cachedEtagMatches = !asset.publicEtag
    || normalizeEtag(asset.publicEtag) === normalizeEtag(publicObject?.etag);
  return {
    assetId: asset.id,
    privateState,
    publicState,
    cachedAvailability: asset.publicAvailability,
    privateSizeBytes: privateObject?.sizeBytes ?? null,
    publicSizeBytes: publicObject?.sizeBytes ?? null,
    privateEtag: normalizeEtag(privateObject?.etag),
    publicEtag: normalizeEtag(publicObject?.etag),
    cachedEtag: normalizeEtag(asset.publicEtag),
    consistent: originMatches && cacheMatches && identityMatches && cachedEtagMatches,
    classification: originMatches && cacheMatches && identityMatches && cachedEtagMatches
      ? "CONSISTENT"
      : "REPAIR_REQUIRED",
  };
}

async function withTimeout(operation, timeoutMs) {
  const controller = new AbortController();
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => operation(controller.signal)),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          const error = new Error("Storage inspection timed out");
          error.code = "STORAGE_INSPECTION_TIMEOUT";
          reject(error);
        }, timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function boundedReferenceInclude() {
  return Object.fromEntries(Object.entries(assetReferenceInclude).map(([name, value]) => [
    name,
    name === "previewSourceJobs"
      ? value
      : { ...value, take: MAX_REFERENCE_FANOUT_PER_RELATION + 1 },
  ]));
}

function hasReferenceFanoutOverflow(asset) {
  return Object.keys(assetReferenceInclude).some((name) =>
    name !== "previewSourceJobs"
    && Array.isArray(asset[name])
    && asset[name].length > MAX_REFERENCE_FANOUT_PER_RELATION);
}

function parseNonNegativeInteger(value) {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function parseContentRangeLength(value) {
  const match = typeof value === "string" ? value.match(/\/(\d+)$/) : null;
  return match ? parseNonNegativeInteger(match[1]) : null;
}

function normalizeEtag(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const trimmed = value.trim();
  if (/^W\//i.test(trimmed)) return null;
  return trimmed.replace(/^"|"$/g, "");
}

function normalizePrivateInspectionTimeout(value) {
  if (value === undefined || value === null) return PRIVATE_INSPECTION_TIMEOUT_MS;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > PRIVATE_INSPECTION_TIMEOUT_MS) {
    throw new TypeError(`privateInspectionTimeoutMs must be an integer from 1 to ${PRIVATE_INSPECTION_TIMEOUT_MS}`);
  }
  return parsed;
}

function validRuntimeBindings(bindings) {
  return Boolean(bindings
    && ["local", "staging", "production"].includes(bindings.environment)
    && /^sha256:[a-f0-9]{64}$/.test(bindings.databaseFingerprint ?? "")
    && /^sha256:[a-f0-9]{64}$/.test(bindings.storageFingerprint ?? "")
    && /^sha256:[a-f0-9]{64}$/.test(bindings.publicEndpointFingerprint ?? "")
    && typeof bindings.backendRevision === "string" && bindings.backendRevision.length > 0
    && /^sha256:[a-f0-9]{64}$/.test(bindings.backendDeploymentEpoch ?? "")
    && typeof bindings.workerRevision === "string" && bindings.workerRevision.length > 0);
}

function sameRuntimeBindings(left, right) {
  return validRuntimeBindings(left) && validRuntimeBindings(right)
    && [
      "environment",
      "databaseFingerprint",
      "storageFingerprint",
      "publicEndpointFingerprint",
      "backendRevision",
      "backendDeploymentEpoch",
      "workerRevision",
    ].every((field) => left[field] === right[field]);
}
