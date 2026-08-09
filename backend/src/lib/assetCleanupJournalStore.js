import { z } from "zod";
import { reduceCleanupJournal } from "./assetCleanupJournal.js";
import {
  ASSET_PRESIGN_LEASE_GRACE_MS,
  ASSET_WRITE_MAINTENANCE_LOCK_ID,
} from "./assetCleanupMaintenance.js";
import {
  countCleanupUnits,
  digestCleanupJournalCandidates,
} from "./assetCleanupCandidates.js";
import { readVerifiedCleanupDryRunArtifact } from "./assetCleanupApproval.js";
import { resolveAssetRuntimeBindingsFromDatabase } from "./assetRuntimeBindings.js";

const digest = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const identity = z.string().min(1).max(1024).regex(/^[^\u0000-\u001f\u007f]+$/);
const approvalSchema = z.object({
  manifestId: z.string().uuid(),
  manifestDigest: digest,
  inventoryDigest: digest,
  targetEnvironment: z.enum(["development", "staging", "production"]),
  executionMode: z.enum(["CANARY", "BATCH"]),
  maxCleanupUnits: z.number().int().min(1).max(5),
  approverIdentity: identity.max(191),
  executorIdentity: identity.max(191),
  executableDigest: digest,
  candidateSetDigest: digest,
  backendRevision: identity.max(191),
  backendDeploymentEpoch: digest,
  databaseFingerprint: digest,
  approvalValidUntil: z.date(),
}).strict();

const appendSchema = z.object({
  eventId: z.string().uuid(),
  operationId: z.string().uuid(),
  candidateType: z.enum(["ASSET_ROW", "FINAL_OBJECT", "STAGING_OBJECT"]),
  candidateIdentity: identity,
  eventType: z.enum([
    "REGISTERED",
    "PRECONDITIONS_VERIFIED",
    "QUARANTINE_VERIFIED",
    "STORAGE_DELETE_VERIFIED",
    "DATABASE_DELETE_VERIFIED",
    "FAILED",
    "RESUME_REQUESTED",
    "COMPLETED",
  ]),
  evidenceDigest: digest.nullish(),
  errorCode: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/).nullish(),
}).strict();
const candidateSchema = z.object({
  candidateType: z.enum(["ASSET_ROW", "FINAL_OBJECT", "STAGING_OBJECT"]),
  candidateIdentity: identity,
  cleanupUnitIdentity: identity,
}).strict();

const TERMINAL_OPERATION_STATUSES = new Set(["COMPLETED", "ROLLED_BACK"]);
const EVIDENCE_EVENTS = new Set([
  "PRECONDITIONS_VERIFIED",
  "QUARANTINE_VERIFIED",
  "STORAGE_DELETE_VERIFIED",
  "DATABASE_DELETE_VERIFIED",
]);

const ACTIVE_OPERATION_STATUSES = ["RUNNING", "FAILED", "ROLLBACK_REQUIRED"];

export async function registerCleanupOperation({
  client,
  approvalArtifact,
  approverIdentity,
  executorIdentity,
}) {
  const verified = readVerifiedCleanupDryRunArtifact(approvalArtifact);
  const parsed = approvalSchema.parse({
    ...verified.approvedOperation,
    approverIdentity,
    executorIdentity,
  });
  const parsedCandidates = z.array(candidateSchema).min(1).max(1_500).parse(verified.journalCandidates);
  if (countCleanupUnits(parsedCandidates) > parsed.maxCleanupUnits) {
    throw new Error("Approved candidates exceed maxCleanupUnits");
  }
  assertUniqueCandidates(parsedCandidates);
  if (digestCleanupJournalCandidates(parsedCandidates) !== parsed.candidateSetDigest) {
    throw new Error("Cleanup candidates do not match the approved candidateSetDigest");
  }
  if (parsed.targetEnvironment === "production"
    && parsed.approverIdentity === parsed.executorIdentity) {
    throw new Error("Production cleanup requires separate approver and executor identities");
  }

  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ASSET_WRITE_MAINTENANCE_LOCK_ID})`;
    const existing = await tx.assetCleanupOperation.findUnique({
      where: { manifestId: parsed.manifestId },
      include: { candidates: true },
    });
    if (existing) return assertRegistrationMatch(existing, parsed, parsedCandidates);
    const currentTime = await readDatabaseTime(tx);
    if (parsed.approvalValidUntil <= currentTime) {
      throw new Error("Cleanup approval artifact expired before registration");
    }
    return tx.assetCleanupOperation.create({
      data: {
        ...parsed,
        candidates: { create: parsedCandidates },
      },
      include: { candidates: true },
    });
  }, { maxWait: 5_000, timeout: 10_000 });
}

export async function appendCleanupJournalEvent({ client, ...input }) {
  const parsed = appendSchema.parse(input);
  if (EVIDENCE_EVENTS.has(parsed.eventType) && !parsed.evidenceDigest) {
    throw new Error(`${parsed.eventType} requires an evidence digest`);
  }
  if (parsed.eventType === "FAILED" && !parsed.errorCode) {
    throw new Error("FAILED requires a sanitized error code");
  }

  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ASSET_WRITE_MAINTENANCE_LOCK_ID})`;
    const replay = await tx.assetCleanupJournalEvent.findUnique({ where: { eventId: parsed.eventId } });
    if (replay) return assertEventReplayMatch(replay, parsed);

    const lockIdentity = `${parsed.candidateType}:${parsed.candidateIdentity}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockIdentity}, 0))`;
    const operation = await tx.assetCleanupOperation.findUnique({
      where: { id: parsed.operationId },
      select: {
        id: true,
        status: true,
        targetEnvironment: true,
        databaseFingerprint: true,
        backendRevision: true,
        backendDeploymentEpoch: true,
        approvalValidUntil: true,
      },
    });
    if (!operation) throw new Error("Cleanup operation was not found");
    if (TERMINAL_OPERATION_STATUSES.has(operation.status)) {
      throw new Error("Cleanup operation is terminal");
    }
    await assertCleanupRuntimeBindingAllowed(tx, operation);
    if (parsed.eventType === "REGISTERED") {
      if (!["PLANNED", "RUNNING"].includes(operation.status)) {
        throw new Error("Cleanup operation is not appendable");
      }
      if (operation.status === "PLANNED") {
        await assertCleanupActivationAllowed(tx, operation, await readDatabaseTime(tx));
      }
    } else if (operation.status !== "RUNNING") {
      throw new Error("Cleanup operation is not running");
    }
    const approvedCandidate = await tx.assetCleanupCandidate.findUnique({
      where: {
        operationId_candidateType_candidateIdentity: {
          operationId: parsed.operationId,
          candidateType: parsed.candidateType,
          candidateIdentity: parsed.candidateIdentity,
        },
      },
      select: { id: true },
    });
    if (!approvedCandidate) throw new Error("Cleanup candidate was not approved");

    const stored = await tx.assetCleanupJournalEvent.findMany({
      where: {
        operationId: parsed.operationId,
        candidateType: parsed.candidateType,
        candidateIdentity: parsed.candidateIdentity,
      },
      orderBy: { sequence: "asc" },
      select: { eventType: true },
    });
    reduceCleanupJournal(parsed.candidateType, [...stored, { eventType: parsed.eventType }]);

    const event = await tx.assetCleanupJournalEvent.create({
      data: {
        ...parsed,
        evidenceDigest: parsed.evidenceDigest ?? null,
        errorCode: parsed.errorCode ?? null,
      },
    });
    if (parsed.eventType === "REGISTERED" && operation.status === "PLANNED") {
      await tx.assetCleanupOperation.update({
        where: { id: operation.id },
        data: { status: "RUNNING", startedAt: new Date() },
      });
    }
    return event;
  }, { maxWait: 5_000, timeout: 10_000 });
}

export async function finalizeCleanupOperation({ client, operationId, now = () => new Date() }) {
  const parsedOperationId = z.string().uuid().parse(operationId);
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ASSET_WRITE_MAINTENANCE_LOCK_ID})`;
    const operation = await tx.assetCleanupOperation.findUnique({
      where: { id: parsedOperationId },
      include: {
        candidates: true,
        journalEvents: { orderBy: { sequence: "asc" }, select: { candidateType: true, candidateIdentity: true, eventType: true } },
      },
    });
    if (!operation) throw new Error("Cleanup operation was not found");
    if (operation.status === "COMPLETED") return operation;
    if (operation.status !== "RUNNING") throw new Error("Cleanup operation is not running");
    await assertCleanupRuntimeBindingAllowed(tx, operation);
    const lastEvents = new Map();
    for (const event of operation.journalEvents) {
      lastEvents.set(candidateKey(event), event.eventType);
    }
    if (operation.candidates.some((candidate) => lastEvents.get(candidateKey(candidate)) !== "COMPLETED")) {
      throw new Error("Cleanup operation candidates are not completed");
    }
    return tx.assetCleanupOperation.update({
      where: { id: operation.id, status: "RUNNING" },
      data: { status: "COMPLETED", completedAt: now() },
    });
  }, { maxWait: 5_000, timeout: 10_000 });
}

export async function markCleanupOperationRollbackRequired({ client, operationId }) {
  const parsedOperationId = z.string().uuid().parse(operationId);
  return client.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ASSET_WRITE_MAINTENANCE_LOCK_ID})`;
    const operation = await tx.assetCleanupOperation.findUnique({
      where: { id: parsedOperationId },
      include: {
        candidates: true,
        journalEvents: { orderBy: { sequence: "asc" }, select: { candidateType: true, candidateIdentity: true, eventType: true } },
      },
    });
    if (!operation || operation.status !== "RUNNING") throw new Error("Cleanup operation is not running");
    await assertCleanupRuntimeBindingAllowed(tx, operation);
    const eventsByCandidate = new Map(operation.candidates.map((candidate) => [candidateKey(candidate), []]));
    for (const event of operation.journalEvents) {
      eventsByCandidate.get(candidateKey(event))?.push({ eventType: event.eventType });
    }
    const hasCurrentlyFailedCandidate = operation.candidates.some((candidate) => {
      const events = eventsByCandidate.get(candidateKey(candidate));
      return events.length > 0 && reduceCleanupJournal(candidate.candidateType, events).failed;
    });
    if (!hasCurrentlyFailedCandidate) throw new Error("Rollback requires a currently failed cleanup candidate");
    const changed = await tx.assetCleanupOperation.updateMany({
      where: { id: parsedOperationId, status: "RUNNING" },
      data: { status: "ROLLBACK_REQUIRED" },
    });
    if (changed.count !== 1) throw new Error("Cleanup operation is not running");
  }, { maxWait: 5_000, timeout: 10_000 });
}

async function assertCleanupActivationAllowed(tx, operationBinding, currentTime) {
  const operationId = operationBinding.id;
  const activeOperation = await tx.assetCleanupOperation.findFirst({
    where: { id: { not: operationId }, status: { in: ACTIVE_OPERATION_STATUSES } },
    select: { id: true },
  });
  if (activeOperation) throw new Error("CLEANUP_OPERATION_ACTIVE");

  const outstandingLease = await tx.assetPresignLease.findFirst({
    where: { OR: [{ outcome: "ACTIVE" }, { mayExpireAt: { gt: currentTime } }] },
    select: { id: true },
  });
  if (outstandingLease) throw new Error("PRESIGN_LEASE_ACTIVE");

  const drainCutoff = new Date(currentTime.getTime() - ASSET_PRESIGN_LEASE_GRACE_MS);
  const [assetCapability, avatarCapability, deploymentBarrier] = await Promise.all([
    tx.assetUploadCapability.findFirst({ where: { expiresAt: { gt: drainCutoff } }, select: { id: true } }),
    tx.profileAvatarUpload.findFirst({ where: { capabilityExpiresAt: { gt: drainCutoff } }, select: { id: true } }),
    tx.assetCleanupBarrier.findUnique({
      where: { id: "pre-lease-capability-drain" },
      select: {
        id: true,
        notBefore: true,
        environment: true,
        databaseFingerprint: true,
        backendRevision: true,
        backendDeploymentEpoch: true,
        attestedAt: true,
      },
    }),
  ]);
  if (assetCapability || avatarCapability) throw new Error("UPLOAD_CAPABILITY_ACTIVE");
  const expectedEnvironment = expectedCleanupEnvironment(operationBinding);
  if (operationBinding.approvalValidUntil <= currentTime) {
    throw new Error("CLEANUP_APPROVAL_EXPIRED");
  }
  if (!deploymentBarrier?.attestedAt
    || deploymentBarrier.environment !== expectedEnvironment
    || deploymentBarrier.databaseFingerprint !== operationBinding.databaseFingerprint
    || deploymentBarrier.backendRevision !== operationBinding.backendRevision
    || deploymentBarrier.backendDeploymentEpoch !== operationBinding.backendDeploymentEpoch) {
    throw new Error("PRESIGN_DEPLOYMENT_ATTESTATION_REQUIRED");
  }
  if (deploymentBarrier.notBefore > currentTime) throw new Error("PRELEASE_CAPABILITY_DRAIN_ACTIVE");
}

async function assertCleanupRuntimeBindingAllowed(tx, operationBinding) {
  const [currentRuntime, deploymentBarrier, currentTime] = await Promise.all([
    resolveAssetRuntimeBindingsFromDatabase(tx, process.env),
    tx.assetCleanupBarrier.findUnique({
      where: { id: "pre-lease-capability-drain" },
      select: {
        notBefore: true,
        environment: true,
        databaseFingerprint: true,
        backendRevision: true,
        backendDeploymentEpoch: true,
        attestedAt: true,
      },
    }),
    readDatabaseTime(tx),
  ]);
  const expectedEnvironment = expectedCleanupEnvironment(operationBinding);
  if (currentRuntime.environment !== expectedEnvironment
    || currentRuntime.databaseFingerprint !== operationBinding.databaseFingerprint
    || currentRuntime.backendRevision !== operationBinding.backendRevision
    || currentRuntime.backendDeploymentEpoch !== operationBinding.backendDeploymentEpoch) {
    throw new Error("CLEANUP_RUNTIME_BINDING_MISMATCH");
  }
  if (!deploymentBarrier?.attestedAt
    || deploymentBarrier.notBefore > currentTime
    || deploymentBarrier.environment !== expectedEnvironment
    || deploymentBarrier.databaseFingerprint !== operationBinding.databaseFingerprint
    || deploymentBarrier.backendRevision !== operationBinding.backendRevision
    || deploymentBarrier.backendDeploymentEpoch !== operationBinding.backendDeploymentEpoch) {
    throw new Error("PRESIGN_DEPLOYMENT_ATTESTATION_REQUIRED");
  }
}

function expectedCleanupEnvironment(operationBinding) {
  return operationBinding.targetEnvironment === "development"
    ? "local"
    : operationBinding.targetEnvironment;
}

async function readDatabaseTime(tx) {
  const rows = await tx.$queryRaw`SELECT clock_timestamp() AT TIME ZONE 'UTC' AS "currentTime"`;
  const currentTime = rows[0]?.currentTime;
  if (!(currentTime instanceof Date)) throw new Error("Database clock is unavailable");
  return currentTime;
}

function assertApprovalMatch(operation, approval) {
  if (!operation) throw new Error("Cleanup operation registration race was not recoverable");
  const matches = Object.entries(approval).every(([key, value]) => sameApprovalValue(operation[key], value));
  if (!matches) throw new Error("Existing cleanup operation approval does not match");
  return operation;
}

function sameApprovalValue(stored, requested) {
  if (stored instanceof Date && requested instanceof Date) return stored.getTime() === requested.getTime();
  return stored === requested;
}

function assertRegistrationMatch(operation, approval, candidates) {
  assertApprovalMatch(operation, approval);
  const expected = candidates.map(candidateKey).sort();
  const actual = operation.candidates.map(candidateKey).sort();
  if (expected.length !== actual.length || expected.some((value, index) => value !== actual[index])) {
    throw new Error("Existing cleanup operation candidates do not match");
  }
  return operation;
}

function assertUniqueCandidates(candidates) {
  const keys = candidates.map(candidateKey);
  if (new Set(keys).size !== keys.length) throw new Error("Cleanup candidates must be unique");
}

function candidateKey(candidate) {
  return `${candidate.candidateType}\u0000${candidate.candidateIdentity}`;
}

function assertEventReplayMatch(stored, requested) {
  const fields = ["operationId", "candidateType", "candidateIdentity", "eventType"];
  const matches = fields.every((field) => stored[field] === requested[field])
    && (stored.evidenceDigest ?? null) === (requested.evidenceDigest ?? null)
    && (stored.errorCode ?? null) === (requested.errorCode ?? null);
  if (!matches) throw new Error("Cleanup journal event idempotency conflict");
  return stored;
}
