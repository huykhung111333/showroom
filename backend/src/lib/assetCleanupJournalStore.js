import { z } from "zod";
import { reduceCleanupJournal } from "./assetCleanupJournal.js";
import { ASSET_WRITE_MAINTENANCE_LOCK_ID } from "./assetCleanupMaintenance.js";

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
}).strict();

const appendSchema = z.object({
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

const TERMINAL_OPERATION_STATUSES = new Set(["COMPLETED", "ROLLED_BACK"]);
const EVIDENCE_EVENTS = new Set([
  "PRECONDITIONS_VERIFIED",
  "QUARANTINE_VERIFIED",
  "STORAGE_DELETE_VERIFIED",
  "DATABASE_DELETE_VERIFIED",
]);

export async function registerCleanupOperation({ client, approval }) {
  const parsed = approvalSchema.parse(approval);
  if (parsed.targetEnvironment === "production"
    && parsed.approverIdentity === parsed.executorIdentity) {
    throw new Error("Production cleanup requires separate approver and executor identities");
  }

  const existing = await client.assetCleanupOperation.findUnique({
    where: { manifestId: parsed.manifestId },
  });
  if (existing) return assertApprovalMatch(existing, parsed);

  try {
    return await client.assetCleanupOperation.create({ data: parsed });
  } catch (error) {
    if (error?.code !== "P2002") throw error;
    const raced = await client.assetCleanupOperation.findUnique({
      where: { manifestId: parsed.manifestId },
    });
    return assertApprovalMatch(raced, parsed);
  }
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
    if (parsed.eventType === "REGISTERED") {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${ASSET_WRITE_MAINTENANCE_LOCK_ID})`;
      const outstandingLease = await tx.assetPresignLease.findFirst({
        where: { mayExpireAt: { gt: new Date() } },
        select: { id: true },
      });
      if (outstandingLease) throw new Error("PRESIGN_LEASE_ACTIVE");
    }
    const lockIdentity = `${parsed.operationId}:${parsed.candidateType}:${parsed.candidateIdentity}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockIdentity}, 0))`;
    const operation = await tx.assetCleanupOperation.findUnique({
      where: { id: parsed.operationId },
      select: { id: true, status: true },
    });
    if (!operation) throw new Error("Cleanup operation was not found");
    if (TERMINAL_OPERATION_STATUSES.has(operation.status)) {
      throw new Error("Cleanup operation is terminal");
    }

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

function assertApprovalMatch(operation, approval) {
  if (!operation) throw new Error("Cleanup operation registration race was not recoverable");
  const matches = Object.entries(approval).every(([key, value]) => operation[key] === value);
  if (!matches) throw new Error("Existing cleanup operation approval does not match");
  return operation;
}
