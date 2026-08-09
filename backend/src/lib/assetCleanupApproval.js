import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import {
  computeUploadSessionCleanupDeadline,
  UPLOAD_CAPABILITY_GRACE_MS,
} from "./assetUploadSessionSweeper.js";
import {
  buildCleanupJournalCandidates,
  countCleanupUnits,
  digestCleanupJournalCandidates,
} from "./assetCleanupCandidates.js";
import { classifyPublicConsistency } from "./assetInventoryManifest.js";
import { canonicalJson } from "./canonicalJson.js";

export { canonicalJson } from "./canonicalJson.js";

export const ASSET_CLEANUP_MANIFEST_VERSION = 1;
export const ASSET_INVENTORY_MAX_AGE_MS = 5 * 60 * 1000;
const verifiedDryRunArtifacts = new WeakMap();

const nullableIdentity = z.union([z.string().min(1).max(512), z.null()]);
const nullableTimestamp = z.string().datetime({ offset: true }).nullable();
const sha256Fingerprint = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const runtimeBindingsSchema = z.object({
  environment: z.enum(["local", "staging", "production"]),
  databaseFingerprint: sha256Fingerprint,
  storageFingerprint: sha256Fingerprint,
  publicEndpointFingerprint: sha256Fingerprint,
  backendRevision: z.string().min(1).max(191),
  backendDeploymentEpoch: sha256Fingerprint,
  workerRevision: z.string().min(1).max(191),
}).strict();
const objectEvidenceSchema = z.object({
  assetId: z.string().min(1).max(191).nullable(),
  key: z.string().min(1).max(1024),
  state: z.enum(["PRESENT", "MISSING"]),
  sizeBytes: z.number().int().nonnegative().nullable(),
  etag: nullableIdentity,
  checksum: nullableIdentity,
  lastModified: z.string().datetime({ offset: true }).nullable(),
}).strict();

const cleanupManifestSchema = z.object({
  schemaVersion: z.literal(ASSET_CLEANUP_MANIFEST_VERSION),
  manifestId: z.string().uuid(),
  action: z.literal("ASSET_CLEANUP"),
  targetEnvironment: z.enum(["development", "staging", "production"]),
  generatedAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }),
  inventoryDigest: z.string().min(1).max(128),
  bindings: z.object({
    executableDigest: z.string().min(1).max(128),
    referenceMatrixVersion: z.number().int().positive(),
    databaseSchemaVersion: z.string().min(1).max(191),
    backendRevision: z.string().min(1).max(191),
    backendDeploymentEpoch: sha256Fingerprint,
    workerRevision: z.string().min(1).max(191),
  }).strict(),
  execution: z.object({
    mode: z.enum(["CANARY", "BATCH"]),
    maxCleanupUnits: z.number().int().min(1).max(5),
  }).strict(),
  candidates: z.object({
    assetRows: z.array(z.object({
      assetId: z.string().min(1).max(191),
      key: z.string().min(1).max(1024),
      status: z.literal("MISSING"),
      updatedAt: z.string().datetime({ offset: true }),
      disposition: z.literal("DELETE_DB_ROW"),
    }).strict()).max(500),
    finalObjects: z.array(objectEvidenceSchema.extend({
      disposition: z.literal("QUARANTINE_THEN_DELETE"),
    }).strict()).max(500),
    stagingObjects: z.array(objectEvidenceSchema.extend({
      uploadSessionId: z.string().min(1).max(191).nullable(),
      disposition: z.literal("DELETE_STAGING_OBJECT"),
    }).strict()).max(500),
  }).strict(),
}).strict();

const inventorySchema = z.object({
  schemaVersion: z.literal(1),
  referenceMatrixVersion: z.number().int().positive(),
  generatedAt: z.string().datetime({ offset: true }),
  runtimeBindings: runtimeBindingsSchema,
  complete: z.literal(true),
  blockers: z.array(z.never()).max(0),
  sections: z.object({
    assets: z.array(z.object({
      id: z.string().min(1),
      key: z.string().min(1),
      kind: z.enum(["MODEL", "HDR", "IMAGE", "OTHER"]),
      status: z.enum(["PENDING", "READY", "INVALID", "MISSING"]),
      organizationId: z.string().nullable(),
      createdByUserId: z.string().nullable(),
      createdAt: z.string().datetime({ offset: true }),
      updatedAt: z.string().datetime({ offset: true }),
      lastValidatedAt: z.string().datetime({ offset: true }).nullable(),
      uploadState: z.string().nullable(),
      storedUploadKey: z.string().nullable(),
      storedUploadKeyState: z.enum(["NONE", "VALID", "INVALID"]),
    }).strict()).max(10_000),
    references: z.array(z.object({
      assetId: z.string().min(1),
      references: z.array(z.object({ type: z.string().min(1), id: z.string().min(1) }).strict()).max(10_000),
    }).strict()).max(10_000),
    finalObjects: z.array(z.object({
      assetId: z.string().min(1),
      key: z.string().min(1),
      state: z.enum(["PRESENT", "MISSING", "UNKNOWN"]),
      sizeBytes: z.number().int().nonnegative().nullable(),
      mimeType: z.string().nullable(),
      etag: nullableIdentity,
      checksum: nullableIdentity,
      lastModified: z.string().datetime({ offset: true }).nullable(),
    }).strict()).max(10_000),
    stagingObjects: z.array(z.object({
      key: z.string().min(1),
      assetId: z.string().min(1).nullable(),
      uploadSessionId: z.string().min(1).nullable(),
      parsedAssetId: z.string().min(1).nullable(),
      state: z.enum(["PRESENT", "MISSING", "UNKNOWN"]),
      sizeBytes: z.number().int().nonnegative().nullable(),
      mimeType: z.string().nullable(),
      etag: nullableIdentity,
      checksum: nullableIdentity,
      lastModified: nullableTimestamp,
      sources: z.array(z.enum(["GLOBAL_LIST", "UPLOAD_SESSION", "STORED_METADATA"])).min(1).max(3),
    }).strict()).max(10_000),
    uploadSessions: z.array(z.object({
      id: z.string().min(1),
      status: z.enum(["PENDING", "UPLOADING", "VALIDATING", "COMPLETED", "FAILED", "CANCELLED", "EXPIRED"]),
      assetId: z.string().min(1).nullable(),
      kind: z.enum(["MODEL", "HDR", "IMAGE", "OTHER"]),
      finalKey: z.string().min(1),
      stagingKey: z.string().min(1),
      expiresAt: z.string().datetime({ offset: true }),
      capabilityExpiresAt: nullableTimestamp,
      capabilityGeneration: z.number().int().nonnegative(),
      capabilities: z.array(z.object({
        generation: z.number().int().positive(),
        issuedAt: nullableTimestamp,
        expiresAt: z.string().datetime({ offset: true }),
        lastErrorCode: nullableIdentity,
      }).strict()).max(1_000),
      validationClaimed: z.boolean(),
      startedValidatingAt: nullableTimestamp,
      completedAt: nullableTimestamp,
      cancelledAt: nullableTimestamp,
      expiredAt: nullableTimestamp,
      cleanupHold: z.boolean(),
      recoveryRequired: z.boolean(),
      cleanupClaimed: z.boolean(),
      cleanupClaimedAt: nullableTimestamp,
      stagingAbsentAt: nullableTimestamp,
      resurrectionCheckDueAt: nullableTimestamp,
      resurrectionCheckedAt: nullableTimestamp,
      lastErrorCode: nullableIdentity,
      createdAt: z.string().datetime({ offset: true }),
      updatedAt: z.string().datetime({ offset: true }),
    }).strict()).max(10_000),
    previewJobs: z.array(z.object({
      id: z.string().min(1),
      sourceAssetId: z.string().min(1),
      outputImageAssetId: z.string().min(1).nullable(),
      status: z.enum(["PENDING", "PROCESSING", "READY", "FAILED"]),
      purpose: z.literal("PRIMARY_PREVIEW"),
      requestedAt: z.string().datetime({ offset: true }),
      startedAt: nullableTimestamp,
      completedAt: nullableTimestamp,
    }).strict()).max(10_000),
    publicEvidence: z.array(z.object({
      assetId: z.string().min(1),
      cached: z.object({
        availability: z.enum(["UNKNOWN", "AVAILABLE", "UNAVAILABLE"]),
        lastVerifiedAt: z.string().datetime({ offset: true }).nullable(),
        etag: nullableIdentity,
        errorCode: nullableIdentity,
      }).strict(),
      live: z.object({
        assetId: z.string().min(1),
        state: z.enum(["PRESENT", "MISSING", "UNKNOWN"]),
        headStatus: z.number().int().nullable(),
        rangeStatus: z.number().int().nullable(),
        sizeBytes: z.number().int().nonnegative().nullable(),
        etag: nullableIdentity,
        errorCode: nullableIdentity,
      }).strict(),
    }).strict()).max(10_000),
    publicConsistency: z.array(z.object({ assetId: z.string().min(1), consistent: z.literal(true) }).passthrough()).max(10_000),
    usageReconciliation: z.object({
      complete: z.literal(true),
      expectedCount: z.number().int().nonnegative(),
      projectedCount: z.number().int().nonnegative(),
      missing: z.array(z.string()),
      stale: z.array(z.string()),
    }).strict(),
    assetUsageRows: z.array(z.object({
      assetId: z.string().min(1),
      refType: z.string().min(1),
      refId: z.string().min(1),
    }).strict()).max(10_000),
  }).passthrough(),
}).passthrough();

export function computeManifestDigest(manifest) {
  return `sha256:${createHash("sha256").update(canonicalJson(manifest)).digest("hex")}`;
}

export function computeInventoryDigest(inventory) {
  return `sha256:${createHash("sha256").update(canonicalJson(withoutVolatileTiming(inventory))).digest("hex")}`;
}

export function evaluateCleanupDryRun({ manifest, presentedDigest, inventory, runtime, now = new Date() } = {}) {
  const blockers = [];
  let parsed;
  const parsedManifest = cleanupManifestSchema.safeParse(manifest);
  if (!parsedManifest.success) {
    return blocked([{ code: "MANIFEST_SCHEMA_INVALID" }]);
  }
  parsed = parsedManifest.data;
  const parsedInventory = inventorySchema.safeParse(inventory);
  if (!parsedInventory.success) {
    return blocked([{ code: "INVENTORY_SCHEMA_INVALID" }]);
  }
  inventory = parsedInventory.data;

  let computedDigest;
  try {
    computedDigest = computeManifestDigest(manifest);
  } catch {
    return blocked([{ code: "MANIFEST_CANONICALIZATION_FAILED" }]);
  }
  if (!digestsEqual(presentedDigest, computedDigest)) {
    blockers.push({ code: "MANIFEST_DIGEST_MISMATCH" });
  }
  validateInventoryCoverage(inventory, blockers);
  let liveInventoryDigest = null;
  try {
    liveInventoryDigest = computeInventoryDigest(inventory);
  } catch {
    blockers.push({ code: "INVENTORY_CANONICALIZATION_FAILED" });
  }
  if (!digestsEqual(parsed.inventoryDigest, liveInventoryDigest)
    || !digestsEqual(runtime?.approvedInventoryDigest, liveInventoryDigest)) {
    blockers.push({ code: "INVENTORY_DIGEST_MISMATCH" });
  }

  const currentTime = now instanceof Date ? now : new Date(now);
  const generatedAt = new Date(parsed.generatedAt);
  const expiresAt = new Date(parsed.expiresAt);
  const inventoryGeneratedAt = new Date(inventory.generatedAt);
  const approvalValidUntil = new Date(Math.min(
    expiresAt.getTime(),
    inventoryGeneratedAt.getTime() + ASSET_INVENTORY_MAX_AGE_MS,
  ));
  if (generatedAt > currentTime || expiresAt <= currentTime || expiresAt <= generatedAt) {
    blockers.push({ code: "MANIFEST_TIME_WINDOW_INVALID" });
  }
  if (inventoryGeneratedAt > generatedAt
    || currentTime.getTime() - inventoryGeneratedAt.getTime() > ASSET_INVENTORY_MAX_AGE_MS
    || generatedAt.getTime() - inventoryGeneratedAt.getTime() > ASSET_INVENTORY_MAX_AGE_MS) {
    blockers.push({ code: "INVENTORY_TIME_WINDOW_INVALID" });
  }
  if (runtime?.writeLockActive !== true || runtime?.presignFreezeActive !== true) {
    blockers.push({ code: "WRITE_QUIESCENCE_NOT_CONFIRMED" });
  }
  if (parsed.execution.mode !== runtime?.executionMode
    || parsed.execution.maxCleanupUnits !== runtime?.maxCleanupUnits) {
    blockers.push({ code: "EXECUTION_BOUND_MISMATCH" });
  }
  if (parsed.targetEnvironment === "production"
    && parsed.execution.mode === "CANARY"
    && parsed.execution.maxCleanupUnits !== 1) {
    blockers.push({ code: "PRODUCTION_CANARY_BOUND_INVALID" });
  }
  const journalCandidates = buildCleanupJournalCandidates(parsed.candidates);
  const cleanupUnitCount = countCleanupUnits(journalCandidates);
  if (cleanupUnitCount > parsed.execution.maxCleanupUnits) {
    blockers.push({ code: "CLEANUP_BATCH_LIMIT_EXCEEDED" });
  }

  const bindingPairs = [
    [parsed.targetEnvironment, runtime?.targetEnvironment],
    [parsed.bindings.executableDigest, runtime?.executableDigest],
    [parsed.bindings.referenceMatrixVersion, runtime?.referenceMatrixVersion],
    [parsed.bindings.databaseSchemaVersion, runtime?.databaseSchemaVersion],
    [parsed.bindings.backendRevision, runtime?.backendRevision],
    [parsed.bindings.backendDeploymentEpoch, runtime?.backendDeploymentEpoch],
    [parsed.bindings.workerRevision, runtime?.workerRevision],
    [parsed.bindings.referenceMatrixVersion, inventory?.referenceMatrixVersion],
    [inventory.runtimeBindings.environment, runtime?.runtimeEnvironment],
    [inventory.runtimeBindings.databaseFingerprint, runtime?.databaseFingerprint],
    [inventory.runtimeBindings.storageFingerprint, runtime?.storageFingerprint],
    [inventory.runtimeBindings.publicEndpointFingerprint, runtime?.publicEndpointFingerprint],
    [inventory.runtimeBindings.backendRevision, runtime?.backendRevision],
    [inventory.runtimeBindings.backendDeploymentEpoch, runtime?.backendDeploymentEpoch],
    [inventory.runtimeBindings.workerRevision, runtime?.workerRevision],
  ];
  if (bindingPairs.some(([expected, actual]) => expected !== actual)) {
    blockers.push({ code: "RUNTIME_BINDING_MISMATCH" });
  }

  const assetsById = indexUnique(inventory?.sections?.assets, (item) => item.id, blockers, "LIVE_ASSET_ID_DUPLICATE");
  const referencesById = indexUnique(inventory?.sections?.references, (item) => item.assetId, blockers, "LIVE_REFERENCE_ID_DUPLICATE");
  const finalByKey = indexUnique(inventory?.sections?.finalObjects, (item) => item.key, blockers, "LIVE_FINAL_KEY_DUPLICATE");
  const stagingByKey = indexUnique(inventory?.sections?.stagingObjects, (item) => item.key, blockers, "LIVE_STAGING_KEY_DUPLICATE");
  const uploadSessionsById = indexUnique(inventory?.sections?.uploadSessions, (item) => item.id, blockers, "LIVE_UPLOAD_SESSION_ID_DUPLICATE");
  const previewJobs = Array.isArray(inventory?.sections?.previewJobs) ? inventory.sections.previewJobs : [];
  const approvedAssetRows = new Set(parsed.candidates.assetRows.map((item) => item.assetId));

  rejectCandidateDuplicates(parsed.candidates.assetRows, (item) => item.assetId, blockers, "CANDIDATE_ASSET_ID_DUPLICATE");
  rejectCandidateDuplicates(parsed.candidates.finalObjects, (item) => item.key, blockers, "CANDIDATE_FINAL_KEY_DUPLICATE");
  rejectCandidateDuplicates(parsed.candidates.stagingObjects, (item) => item.key, blockers, "CANDIDATE_STAGING_KEY_DUPLICATE");

  for (const candidate of parsed.candidates.assetRows) {
    const live = assetsById.get(candidate.assetId);
    if (!live || !sameFields(candidate, live, ["key", "status", "updatedAt"])) {
      blockers.push({ code: "ASSET_ROW_DRIFT", assetId: candidate.assetId });
    }
    const references = referencesById.get(candidate.assetId)?.references;
    if (!Array.isArray(references) || references.length > 0) {
      blockers.push({ code: "LIVE_REFERENCE_DRIFT", assetId: candidate.assetId });
    }
    if (previewJobs.some((job) => [job.sourceAssetId, job.outputImageAssetId].includes(candidate.assetId)
      && ["PENDING", "PROCESSING"].includes(job.status))) {
      blockers.push({ code: "ACTIVE_PREVIEW_JOB_BLOCKS_DELETE", assetId: candidate.assetId });
    }
    if ([...uploadSessionsById.values()].some((session) => session.assetId === candidate.assetId
      || session.finalKey === candidate.key)) {
      blockers.push({ code: "UPLOAD_SESSION_OWNS_ASSET", assetId: candidate.assetId });
    }
  }
  for (const candidate of parsed.candidates.finalObjects) {
    if (!sameObjectEvidence(candidate, finalByKey.get(candidate.key))) {
      blockers.push({ code: "FINAL_OBJECT_DRIFT", key: candidate.key });
    }
    if (!candidate.assetId || !approvedAssetRows.has(candidate.assetId)) {
      blockers.push({ code: "FINAL_OBJECT_ASSET_NOT_APPROVED", key: candidate.key });
    }
  }
  for (const candidate of parsed.candidates.stagingObjects) {
    if (!sameObjectEvidence(candidate, stagingByKey.get(candidate.key))) {
      blockers.push({ code: "STAGING_OBJECT_DRIFT", key: candidate.key });
    }
    const sessionsForKey = [...uploadSessionsById.values()].filter((session) => session.stagingKey === candidate.key);
    if (candidate.uploadSessionId === null) {
      if (!candidate.assetId || !approvedAssetRows.has(candidate.assetId) || sessionsForKey.length > 0) {
        blockers.push({ code: "STAGING_OBJECT_OWNER_NOT_APPROVED", key: candidate.key });
      }
    } else {
      const session = uploadSessionsById.get(candidate.uploadSessionId);
      if (!session || session.stagingKey !== candidate.key || sessionUnsafeForCleanup(session, currentTime)) {
        blockers.push({ code: "UPLOAD_SESSION_NOT_SAFE_FOR_CLEANUP", uploadSessionId: candidate.uploadSessionId });
      }
    }
  }

  if (blockers.length > 0) return blocked(blockers, computedDigest);
  const candidateSetDigest = digestCleanupJournalCandidates(journalCandidates);
  const result = {
    ok: true,
    manifestId: parsed.manifestId,
    computedDigest,
    blockers: [],
    candidateSetDigest,
    journalCandidates,
    approvedOperation: {
      manifestId: parsed.manifestId,
      manifestDigest: computedDigest,
      inventoryDigest: liveInventoryDigest,
      targetEnvironment: parsed.targetEnvironment,
      executionMode: parsed.execution.mode,
      maxCleanupUnits: parsed.execution.maxCleanupUnits,
      executableDigest: parsed.bindings.executableDigest,
      candidateSetDigest,
      backendRevision: parsed.bindings.backendRevision,
      backendDeploymentEpoch: parsed.bindings.backendDeploymentEpoch,
      databaseFingerprint: inventory.runtimeBindings.databaseFingerprint,
      approvalValidUntil,
    },
    eligible: {
      assetIds: parsed.candidates.assetRows.map((item) => item.assetId).sort(),
      finalKeys: parsed.candidates.finalObjects.map((item) => item.key).sort(),
      stagingKeys: parsed.candidates.stagingObjects.map((item) => item.key).sort(),
    },
  };
  verifiedDryRunArtifacts.set(result, structuredClone({
    approvedOperation: result.approvedOperation,
    journalCandidates: result.journalCandidates,
  }));
  return result;
}

export function readVerifiedCleanupDryRunArtifact(value) {
  const verified = value && typeof value === "object" ? verifiedDryRunArtifacts.get(value) : null;
  if (!verified) throw new Error("Cleanup registration requires a verified dry-run artifact");
  return structuredClone(verified);
}

function withoutVolatileTiming(value) {
  if (Array.isArray(value)) return value.map(withoutVolatileTiming);
  if (!value || typeof value !== "object" || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== "elapsedMs")
    .map(([key, item]) => [key, withoutVolatileTiming(item)]));
}

function digestsEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function indexUnique(items, keyFor, blockers, blockerCode) {
  const index = new Map();
  if (!Array.isArray(items)) return index;
  for (const item of items) {
    const key = keyFor(item);
    if (index.has(key)) blockers.push({ code: blockerCode });
    else index.set(key, item);
  }
  return index;
}

function rejectCandidateDuplicates(items, keyFor, blockers, code) {
  const seen = new Set();
  for (const item of items) {
    const key = keyFor(item);
    if (seen.has(key)) blockers.push({ code });
    seen.add(key);
  }
}

function sameFields(candidate, live, fields) {
  return Boolean(live) && fields.every((field) => candidate[field] === live[field]);
}

function sameObjectEvidence(candidate, live) {
  return Boolean(live) && sameFields(candidate, live, [
    "assetId",
    "key",
    "state",
    "sizeBytes",
    "etag",
    "checksum",
    "lastModified",
  ]);
}

function validateInventoryCoverage(inventory, blockers) {
  const assetIds = inventory.sections.assets.map((item) => item.id);
  const expected = new Set(assetIds);
  if (expected.size !== assetIds.length) blockers.push({ code: "LIVE_ASSET_ID_DUPLICATE" });
  for (const [name, rows] of [
    ["references", inventory.sections.references],
    ["finalObjects", inventory.sections.finalObjects],
    ["publicConsistency", inventory.sections.publicConsistency],
    ["publicEvidence", inventory.sections.publicEvidence],
  ]) {
    const ids = rows.map((item) => item.assetId);
    const unique = new Set(ids);
    if (unique.size !== ids.length
      || unique.size !== expected.size
      || [...expected].some((id) => !unique.has(id))) {
      blockers.push({ code: "INVENTORY_ASSET_COVERAGE_INVALID", section: name });
    }
  }
  if (inventory.sections.usageReconciliation.projectedCount !== inventory.sections.assetUsageRows.length) {
    blockers.push({ code: "ASSET_USAGE_CARDINALITY_INVALID" });
  }
  const expectedUsage = new Set(inventory.sections.references.flatMap((row) =>
    row.references.map((reference) => `${row.assetId}\u0000${reference.type}\u0000${reference.id}`)));
  const projectedUsage = new Set(inventory.sections.assetUsageRows.map((row) =>
    `${row.assetId}\u0000${row.refType}\u0000${row.refId}`));
  const referenceIdentityCount = inventory.sections.references.reduce(
    (count, row) => count + row.references.length,
    0,
  );
  if (expectedUsage.size !== referenceIdentityCount || projectedUsage.size !== inventory.sections.assetUsageRows.length) {
    blockers.push({ code: "ASSET_USAGE_DUPLICATE_IDENTITY" });
  }
  const missing = [...expectedUsage].filter((item) => !projectedUsage.has(item)).sort();
  const stale = [...projectedUsage].filter((item) => !expectedUsage.has(item)).sort();
  const declaredUsage = inventory.sections.usageReconciliation;
  if (missing.length > 0 || stale.length > 0
    || declaredUsage.expectedCount !== expectedUsage.size
    || declaredUsage.projectedCount !== inventory.sections.assetUsageRows.length
    || JSON.stringify(declaredUsage.missing) !== JSON.stringify(missing)
    || JSON.stringify(declaredUsage.stale) !== JSON.stringify(stale)) {
    blockers.push({ code: "ASSET_USAGE_RECONCILIATION_INVALID" });
  }
  const finalById = new Map(inventory.sections.finalObjects.map((item) => [item.assetId, item]));
  const publicById = new Map(inventory.sections.publicEvidence.map((item) => [item.assetId, item]));
  const declaredPublicById = new Map(inventory.sections.publicConsistency.map((item) => [item.assetId, item]));
  for (const asset of inventory.sections.assets) {
    const publicEvidence = publicById.get(asset.id);
    const recomputed = classifyPublicConsistency({
      publicAvailability: publicEvidence?.cached.availability,
      publicEtag: publicEvidence?.cached.etag,
    }, finalById.get(asset.id), publicEvidence?.live);
    if (!recomputed.consistent || declaredPublicById.get(asset.id)?.consistent !== recomputed.consistent) {
      blockers.push({ code: "PUBLIC_EVIDENCE_NOT_RECONCILED", assetId: asset.id });
    }
  }
}

function sessionUnsafeForCleanup(session, now) {
  const terminal = new Set(["COMPLETED", "FAILED", "CANCELLED", "EXPIRED"]);
  if (!terminal.has(session.status)) return true;
  if (session.cleanupHold || session.recoveryRequired || session.cleanupClaimed || session.validationClaimed) return true;
  const deadline = computeUploadSessionCleanupDeadline(session, UPLOAD_CAPABILITY_GRACE_MS);
  if (Number.isNaN(deadline.getTime()) || deadline > now) return true;
  const declaredCapabilityExpiry = session.capabilityExpiresAt ? new Date(session.capabilityExpiresAt) : null;
  return (session.capabilities ?? []).some((item) => {
    const expiry = new Date(item.expiresAt);
    return Number.isNaN(expiry.getTime())
      || !declaredCapabilityExpiry
      || expiry > declaredCapabilityExpiry;
  });
}

function blocked(blockers, computedDigest = null) {
  return {
    ok: false,
    computedDigest,
    blockers,
    eligible: { assetIds: [], finalKeys: [], stagingKeys: [] },
  };
}
