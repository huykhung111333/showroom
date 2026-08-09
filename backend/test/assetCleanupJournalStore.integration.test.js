import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { Client } from "pg";

process.env.NODE_ENV = "test";
process.env.SHOWROOM_ENVIRONMENT = "staging";
process.env.GIT_COMMIT_SHA = "abcdef1";
process.env.ASSET_PRESIGN_DEPLOYMENT_EPOCH = "cleanup-journal-integration-epoch";
process.env.ASSET_DATABASE_GENERATION = "cleanup-journal-database-generation";
delete process.env.RENDER_INSTANCE_ID;

const [{ default: prisma }, {
  appendCleanupJournalEvent,
  finalizeCleanupOperation,
  markCleanupOperationRollbackRequired,
  registerCleanupOperation,
}] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/assetCleanupJournalStore.js"),
]);
const { ASSET_WRITE_MAINTENANCE_LOCK_ID, withAssetPresignLease } = await import("../src/lib/assetCleanupMaintenance.js");
const { verifiedCleanupDryRun, cleanupTestBindings } = await import("../test-support/assetCleanupApprovalFixture.js");
const { readVerifiedCleanupDryRunArtifact } = await import("../src/lib/assetCleanupApproval.js");
const { resolveAssetRuntimeBindingsFromDatabase } = await import("../src/lib/assetRuntimeBindings.js");
const databaseRuntimeBindings = await resolveAssetRuntimeBindingsFromDatabase(prisma, process.env);
const CLEANUP_TEST_BINDINGS = {
  ...cleanupTestBindings(),
  databaseFingerprint: databaseRuntimeBindings.databaseFingerprint,
};

const operationIds = [];

before(async () => {
  await prisma.assetCleanupBarrier.updateMany({
    data: {
      notBefore: new Date(0),
      attestedAt: new Date(0),
      environment: "staging",
      databaseFingerprint: CLEANUP_TEST_BINDINGS.databaseFingerprint,
      backendRevision: CLEANUP_TEST_BINDINGS.backendRevision,
      backendDeploymentEpoch: CLEANUP_TEST_BINDINGS.backendDeploymentEpoch,
    },
  });
});

after(async () => {
  await prisma.assetCleanupJournalEvent.deleteMany({ where: { operationId: { in: operationIds } } });
  await prisma.assetCleanupCandidate.deleteMany({ where: { operationId: { in: operationIds } } });
  await prisma.assetCleanupOperation.deleteMany({ where: { id: { in: operationIds } } });
  await prisma.$disconnect();
});

function candidates(...identities) {
  return identities.map((candidateIdentity) => ({
    candidateType: "ASSET_ROW",
    candidateIdentity,
    cleanupUnitIdentity: `asset:${candidateIdentity}`,
  }));
}

function artifactFor(approvedCandidates = candidates("asset-1"), overrides = {}) {
  const assetIds = [...new Set(approvedCandidates.map((candidate) => {
    if (candidate.candidateType === "ASSET_ROW") return candidate.candidateIdentity;
    return candidate.cleanupUnitIdentity.startsWith("asset:")
      ? candidate.cleanupUnitIdentity.slice("asset:".length)
      : null;
  }).filter(Boolean))];
  return verifiedCleanupDryRun({
    assetIds,
    finalObjects: approvedCandidates
      .filter((candidate) => candidate.candidateType === "FINAL_OBJECT")
      .map((candidate) => ({ assetId: candidate.cleanupUnitIdentity.slice("asset:".length), key: candidate.candidateIdentity })),
    stagingObjects: approvedCandidates
      .filter((candidate) => candidate.candidateType === "STAGING_OBJECT")
      .map((candidate) => ({ assetId: candidate.cleanupUnitIdentity.slice("asset:".length), key: candidate.candidateIdentity })),
    maxCleanupUnits: overrides.maxCleanupUnits ?? Math.max(1, assetIds.length),
    targetEnvironment: overrides.targetEnvironment ?? "staging",
    executionMode: overrides.executionMode ?? "BATCH",
    manifestId: overrides.manifestId,
    executableDigest: overrides.executableDigest,
    now: overrides.now,
    runtimeBindings: CLEANUP_TEST_BINDINGS,
    manifestTtlMs: overrides.manifestTtlMs,
  });
}

function register(approvalArtifact, identities = {}) {
  return registerCleanupOperation({
    client: prisma,
    approvalArtifact,
    approverIdentity: identities.approverIdentity ?? "release-approver",
    executorIdentity: identities.executorIdentity ?? "release-executor",
  });
}

function append(input) {
  return appendCleanupJournalEvent({ eventId: randomUUID(), ...input });
}

async function completeAssetRow(base) {
  await append({ ...base, eventType: "PRECONDITIONS_VERIFIED", evidenceDigest: `sha256:${"1".repeat(64)}` });
  await append({ ...base, eventType: "DATABASE_DELETE_VERIFIED", evidenceDigest: `sha256:${"2".repeat(64)}` });
  await append({ ...base, eventType: "COMPLETED" });
  await finalizeCleanupOperation({ client: prisma, operationId: base.operationId });
}

test("operation registration is exact-idempotent and rejects approval drift", async () => {
  const approvedCandidates = candidates("asset-1");
  const manifestId = randomUUID();
  const input = artifactFor(approvedCandidates, { manifestId, maxCleanupUnits: 1 });
  const first = await register(input);
  operationIds.push(first.id);
  const second = await register(input);
  assert.equal(second.id, first.id);

  await assert.rejects(
    register(artifactFor(approvedCandidates, {
      manifestId,
      maxCleanupUnits: 1,
      executableDigest: `sha256:${"f".repeat(64)}`,
    })),
    /approval does not match/,
  );
  await assert.rejects(
    register({ ...input }),
    /verified dry-run artifact/,
  );
  assert.throws(
    () => artifactFor(candidates("asset-1", "asset-2"), { maxCleanupUnits: 1 }),
    /CLEANUP_BATCH_LIMIT_EXCEEDED/,
  );
});

test("an exact registration retry returns the committed operation after approval expiry", async () => {
  const artifact = artifactFor(candidates("asset-registration-replay"), {
    maxCleanupUnits: 1,
    now: new Date(Date.now() - 10 * 60 * 1000),
  });
  const verified = readVerifiedCleanupDryRunArtifact(artifact);
  const seeded = await prisma.assetCleanupOperation.create({
    data: {
      ...verified.approvedOperation,
      approverIdentity: "release-approver",
      executorIdentity: "release-executor",
      candidates: { create: verified.journalCandidates },
    },
    include: { candidates: true },
  });
  operationIds.push(seeded.id);
  const replay = await register(artifact);
  assert.equal(replay.id, seeded.id);
});

test("production registration requires separate approver and executor identities", async () => {
  const approvedCandidates = candidates("asset-production");
  await assert.rejects(
    register(
      artifactFor(approvedCandidates, { targetEnvironment: "production", maxCleanupUnits: 1 }),
      { approverIdentity: "same", executorIdentity: "same" },
    ),
    /separate approver and executor/,
  );
});

test("verified artifact binds manifest membership while quota counts logical cleanup units", async () => {
  const approvedCandidates = [
    ...candidates("asset-composite"),
    {
      candidateType: "FINAL_OBJECT",
      candidateIdentity: "models/composite.glb",
      cleanupUnitIdentity: "asset:asset-composite",
    },
  ];
  const approved = artifactFor(approvedCandidates, { maxCleanupUnits: 1 });
  const operation = await register(approved);
  operationIds.push(operation.id);
  await assert.rejects(
    register({ ...approved, journalCandidates: candidates("asset-tampered") }),
    /verified dry-run artifact/,
  );
});

test("registration accepts more than fifteen raw candidates when they are one logical unit", async () => {
  const assetId = "asset-many-staging";
  const approved = artifactFor([
    ...candidates(assetId),
    ...Array.from({ length: 16 }, (_, index) => ({
      candidateType: "STAGING_OBJECT",
      candidateIdentity: `uploads/${assetId}/attempt-${index}.glb`,
      cleanupUnitIdentity: `asset:${assetId}`,
    })),
  ], { maxCleanupUnits: 1 });
  const operation = await register(approved);
  operationIds.push(operation.id);
  assert.equal(operation.candidates.length, 17);
});

test("registration rejects a sealed artifact after its verified freshness window", async () => {
  const expiredArtifact = artifactFor(candidates("asset-expired-registration"), {
    maxCleanupUnits: 1,
    now: new Date(Date.now() - 10 * 60 * 1000),
  });
  await assert.rejects(register(expiredArtifact), /expired before registration/);
});

test("registration uses wall clock after waiting across approval expiry", async () => {
  const artifact = artifactFor(candidates("asset-registration-lock-expiry"), {
    maxCleanupUnits: 1,
    manifestTtlMs: 1_000,
  });
  const locker = new Client({ connectionString: process.env.DATABASE_URL });
  await locker.connect();
  await locker.query("BEGIN");
  await locker.query("SELECT pg_advisory_xact_lock($1)", [ASSET_WRITE_MAINTENANCE_LOCK_ID]);
  const pending = register(artifact);
  try {
    await new Promise((resolve) => setTimeout(resolve, 1_250));
    await locker.query("COMMIT");
    await assert.rejects(pending, /expired before registration/);
  } finally {
    await locker.query("ROLLBACK").catch(() => {});
    await locker.end();
  }
});

test("journal append persists only valid ordered transitions", async () => {
  const approvedCandidates = [{ candidateType: "FINAL_OBJECT", candidateIdentity: "models/missing.glb", cleanupUnitIdentity: "asset:asset-missing" }];
  const operation = await register(artifactFor(approvedCandidates, { maxCleanupUnits: 1 }));
  operationIds.push(operation.id);
  const base = {
    client: prisma,
    operationId: operation.id,
    candidateType: "FINAL_OBJECT",
    candidateIdentity: "models/missing.glb",
  };

  for (const eventType of ["REGISTERED", "PRECONDITIONS_VERIFIED", "QUARANTINE_VERIFIED"]) {
    await append({ ...base, eventType, evidenceDigest: `sha256:${"e".repeat(64)}` });
  }
  await assert.rejects(
    append({ ...base, eventType: "COMPLETED" }),
    /STORAGE_DELETE_VERIFIED/,
  );
  await assert.rejects(
    append({
      ...base,
      candidateIdentity: "models/not-approved.glb",
      eventType: "REGISTERED",
    }),
    /not approved/,
  );

  const stored = await prisma.assetCleanupJournalEvent.findMany({
    where: { operationId: operation.id },
    orderBy: { sequence: "asc" },
  });
  assert.deepEqual(stored.map(({ eventType }) => eventType), [
    "REGISTERED",
    "PRECONDITIONS_VERIFIED",
    "QUARANTINE_VERIFIED",
  ]);
  assert.equal(stored.every(({ metadata }) => metadata === null), true);
  assert.equal((await prisma.assetCleanupOperation.findUnique({ where: { id: operation.id } })).status, "RUNNING");
  await assert.rejects(
    append({
      client: prisma,
      operationId: operation.id,
      candidateType: "STAGING_OBJECT",
      candidateIdentity: "uploads/missing.bin",
      eventType: "PRECONDITIONS_VERIFIED",
    }),
    /evidence digest/,
  );
  await append({ ...base, eventType: "STORAGE_DELETE_VERIFIED", evidenceDigest: `sha256:${"f".repeat(64)}` });
  const completionEventId = randomUUID();
  const completed = await append({ ...base, eventId: completionEventId, eventType: "COMPLETED" });
  assert.equal((await append({ ...base, eventId: completionEventId, eventType: "COMPLETED" })).id, completed.id);
  await assert.rejects(
    append({ ...base, eventId: completionEventId, eventType: "FAILED", errorCode: "CONFLICT" }),
    /idempotency conflict/,
  );
  const assetRowBase = {
    client: prisma,
    operationId: operation.id,
    candidateType: "ASSET_ROW",
    candidateIdentity: "asset-missing",
  };
  await append({ ...assetRowBase, eventType: "REGISTERED" });
  await completeAssetRow(assetRowBase);
  await finalizeCleanupOperation({ client: prisma, operationId: operation.id });
  assert.equal((await prisma.assetCleanupOperation.findUnique({ where: { id: operation.id } })).status, "COMPLETED");
});

test("cleanup activation rejects an issued lease until its full TTL and grace drain", async () => {
  const approvedCandidates = candidates("asset-lock-proof");
  const operation = await register(artifactFor(approvedCandidates, { maxCleanupUnits: 1 }));
  operationIds.push(operation.id);
  let releasePermit;
  let permitStarted;
  const started = new Promise((resolve) => { permitStarted = resolve; });
  const release = new Promise((resolve) => { releasePermit = resolve; });
  const permit = withAssetPresignLease(prisma, {
    scope: "TEST_UPLOAD",
    maxTtlSeconds: 900,
  }, async () => {
    permitStarted();
    await release;
  });
  await started;

  const activate = () => append({
    client: prisma, operationId: operation.id, candidateType: "ASSET_ROW",
    candidateIdentity: "asset-lock-proof", eventType: "REGISTERED",
  });
  await assert.rejects(activate(), /PRESIGN_LEASE_ACTIVE/);
  assert.equal((await prisma.assetCleanupOperation.findUnique({ where: { id: operation.id } })).status, "PLANNED");

  releasePermit();
  await permit;
  await assert.rejects(activate(), /PRESIGN_LEASE_ACTIVE/);
  await prisma.assetPresignLease.updateMany({ data: { mayExpireAt: new Date(0) } });
  await activate();
  assert.equal((await prisma.assetCleanupOperation.findUnique({ where: { id: operation.id } })).status, "RUNNING");
  await completeAssetRow({ client: prisma, operationId: operation.id, candidateType: "ASSET_ROW", candidateIdentity: "asset-lock-proof" });
});

test("active leases never age out and pre-existing capabilities must drain", async () => {
  const approvedCandidates = candidates("asset-drain-proof");
  const operation = await register(artifactFor(approvedCandidates, { maxCleanupUnits: 1 }));
  operationIds.push(operation.id);
  const lease = await prisma.assetPresignLease.create({
    data: { scope: "TEST_UPLOAD", mayExpireAt: new Date(0), outcome: "ACTIVE" },
  });
  const activate = () => append({
    client: prisma, operationId: operation.id, candidateType: "ASSET_ROW",
    candidateIdentity: "asset-drain-proof", eventType: "REGISTERED",
  });
  await assert.rejects(activate(), /PRESIGN_LEASE_ACTIVE/);
  await prisma.assetPresignLease.update({ where: { id: lease.id }, data: { outcome: "CAPABILITY_PERSISTED", settledAt: new Date(0) } });

  const session = await prisma.assetUploadSession.create({
    data: {
      scopeKey: `drain:${randomUUID()}`, idempotencyKey: randomUUID(), requestHash: "drain",
      finalKey: `models/${randomUUID()}.glb`, stagingKey: `uploads/${randomUUID()}.glb`,
      kind: "MODEL", filename: "drain.glb", declaredSizeBytes: 1n,
      declaredContentType: "model/gltf-binary", expiresAt: new Date(Date.now() + 60_000),
    },
  });
  await prisma.assetUploadCapability.create({
    data: { sessionId: session.id, generation: 1, issuedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) },
  });
  await assert.rejects(activate(), /UPLOAD_CAPABILITY_ACTIVE/);
  await prisma.assetUploadSession.delete({ where: { id: session.id } });
  await activate();
  await completeAssetRow({ client: prisma, operationId: operation.id, candidateType: "ASSET_ROW", candidateIdentity: "asset-drain-proof" });
});

test("cleanup activation rejects a stale deployment epoch or database attestation", async () => {
  const approvedCandidates = candidates("asset-attestation-proof");
  const operation = await register(artifactFor(approvedCandidates, { maxCleanupUnits: 1 }));
  operationIds.push(operation.id);
  const activate = () => append({
    client: prisma,
    operationId: operation.id,
    candidateType: "ASSET_ROW",
    candidateIdentity: "asset-attestation-proof",
    eventType: "REGISTERED",
  });
  await prisma.assetCleanupBarrier.updateMany({
    data: { backendDeploymentEpoch: `sha256:${"2".repeat(64)}` },
  });
  await assert.rejects(activate(), /PRESIGN_DEPLOYMENT_ATTESTATION_REQUIRED/);
  await prisma.assetCleanupBarrier.updateMany({
    data: {
      backendDeploymentEpoch: CLEANUP_TEST_BINDINGS.backendDeploymentEpoch,
      databaseFingerprint: `sha256:${"f".repeat(64)}`,
    },
  });
  await assert.rejects(activate(), /PRESIGN_DEPLOYMENT_ATTESTATION_REQUIRED/);
  await prisma.assetCleanupBarrier.updateMany({
    data: { databaseFingerprint: CLEANUP_TEST_BINDINGS.databaseFingerprint },
  });
  await activate();
  await completeAssetRow({
    client: prisma,
    operationId: operation.id,
    candidateType: "ASSET_ROW",
    candidateIdentity: "asset-attestation-proof",
  });
});

test("cleanup activation binds operation and barrier to the current process runtime", async () => {
  const approvedCandidates = candidates("asset-runtime-proof");
  const operation = await register(artifactFor(approvedCandidates, { maxCleanupUnits: 1 }));
  operationIds.push(operation.id);
  const originalEpoch = process.env.ASSET_PRESIGN_DEPLOYMENT_EPOCH;
  process.env.ASSET_PRESIGN_DEPLOYMENT_EPOCH = "restarted-backend-instance";
  await assert.rejects(
    append({
      client: prisma,
      operationId: operation.id,
      candidateType: "ASSET_ROW",
      candidateIdentity: "asset-runtime-proof",
      eventType: "REGISTERED",
    }),
    /CLEANUP_RUNTIME_BINDING_MISMATCH/,
  );
  process.env.ASSET_PRESIGN_DEPLOYMENT_EPOCH = originalEpoch;
  await prisma.assetCleanupOperation.update({
    where: { id: operation.id },
    data: { approvalValidUntil: new Date(0) },
  });
  await assert.rejects(
    append({
      client: prisma,
      operationId: operation.id,
      candidateType: "ASSET_ROW",
      candidateIdentity: "asset-runtime-proof",
      eventType: "REGISTERED",
    }),
    /CLEANUP_APPROVAL_EXPIRED/,
  );
});

test("approval expiry gates only the atomic PLANNED to RUNNING activation", async () => {
  const operation = await register(artifactFor(candidates("asset-expiry-a", "asset-expiry-b"), {
    maxCleanupUnits: 2,
  }));
  operationIds.push(operation.id);
  await append({
    client: prisma,
    operationId: operation.id,
    candidateType: "ASSET_ROW",
    candidateIdentity: "asset-expiry-a",
    eventType: "REGISTERED",
  });
  await prisma.assetCleanupOperation.update({
    where: { id: operation.id },
    data: { approvalValidUntil: new Date(0) },
  });
  await append({
    client: prisma,
    operationId: operation.id,
    candidateType: "ASSET_ROW",
    candidateIdentity: "asset-expiry-b",
    eventType: "REGISTERED",
  });
  assert.equal(
    await prisma.assetCleanupJournalEvent.count({ where: { operationId: operation.id, eventType: "REGISTERED" } }),
    2,
  );
  for (const candidateIdentity of ["asset-expiry-a", "asset-expiry-b"]) {
    const base = { client: prisma, operationId: operation.id, candidateType: "ASSET_ROW", candidateIdentity };
    await append({ ...base, eventType: "PRECONDITIONS_VERIFIED", evidenceDigest: `sha256:${"1".repeat(64)}` });
    await append({ ...base, eventType: "DATABASE_DELETE_VERIFIED", evidenceDigest: `sha256:${"2".repeat(64)}` });
    await append({ ...base, eventType: "COMPLETED" });
  }
  await finalizeCleanupOperation({ client: prisma, operationId: operation.id });
});

test("activation uses wall clock after waiting across approval expiry", async () => {
  const operation = await register(artifactFor(candidates("asset-activation-lock-expiry"), {
    maxCleanupUnits: 1,
    manifestTtlMs: 1_000,
  }));
  operationIds.push(operation.id);
  const locker = new Client({ connectionString: process.env.DATABASE_URL });
  await locker.connect();
  await locker.query("BEGIN");
  await locker.query("SELECT pg_advisory_xact_lock($1)", [ASSET_WRITE_MAINTENANCE_LOCK_ID]);
  const pending = append({
    client: prisma,
    operationId: operation.id,
    candidateType: "ASSET_ROW",
    candidateIdentity: "asset-activation-lock-expiry",
    eventType: "REGISTERED",
  });
  try {
    await new Promise((resolve) => setTimeout(resolve, 1_250));
    await locker.query("COMMIT");
    await assert.rejects(pending, /CLEANUP_APPROVAL_EXPIRED/);
  } finally {
    await locker.query("ROLLBACK").catch(() => {});
    await locker.end();
  }
});

test("active cleanup rejects every mutation after runtime or database generation changes", async () => {
  const operation = await register(artifactFor(candidates("asset-active-runtime"), { maxCleanupUnits: 1 }));
  operationIds.push(operation.id);
  const base = {
    client: prisma,
    operationId: operation.id,
    candidateType: "ASSET_ROW",
    candidateIdentity: "asset-active-runtime",
  };
  await append({ ...base, eventType: "REGISTERED" });
  const originalGeneration = process.env.ASSET_DATABASE_GENERATION;
  process.env.ASSET_DATABASE_GENERATION = "restored-database-generation";
  await assert.rejects(
    append({ ...base, eventType: "PRECONDITIONS_VERIFIED", evidenceDigest: `sha256:${"1".repeat(64)}` }),
    /CLEANUP_RUNTIME_BINDING_MISMATCH/,
  );
  await assert.rejects(
    finalizeCleanupOperation({ client: prisma, operationId: operation.id }),
    /CLEANUP_RUNTIME_BINDING_MISMATCH/,
  );
  process.env.ASSET_DATABASE_GENERATION = originalGeneration;
  await prisma.assetCleanupBarrier.updateMany({ data: { attestedAt: null } });
  await assert.rejects(
    append({ ...base, eventType: "PRECONDITIONS_VERIFIED", evidenceDigest: `sha256:${"1".repeat(64)}` }),
    /PRESIGN_DEPLOYMENT_ATTESTATION_REQUIRED/,
  );
  await prisma.assetCleanupBarrier.updateMany({ data: { attestedAt: new Date(0) } });
  await completeAssetRow(base);
});

test("cleanup activation rejects a caller-supplied clock", async () => {
  const operation = await register(artifactFor(candidates("asset-untrusted-clock"), { maxCleanupUnits: 1 }));
  operationIds.push(operation.id);
  await assert.rejects(
    appendCleanupJournalEvent({
      client: prisma,
      eventId: randomUUID(),
      operationId: operation.id,
      candidateType: "ASSET_ROW",
      candidateIdentity: "asset-untrusted-clock",
      eventType: "REGISTERED",
      now: () => new Date(0),
    }),
    /unrecognized key/i,
  );
});

test("only one cleanup operation can run and finalization requires every approved candidate", async () => {
  const firstCandidates = candidates("asset-a");
  const secondCandidates = candidates("asset-b");
  const first = await register(artifactFor(firstCandidates, { maxCleanupUnits: 1 }));
  const second = await register(artifactFor(secondCandidates, { maxCleanupUnits: 1 }));
  operationIds.push(first.id, second.id);
  const base = (operationId, candidateIdentity) => ({ client: prisma, operationId, candidateType: "ASSET_ROW", candidateIdentity });
  await append({ ...base(first.id, "asset-a"), eventType: "REGISTERED" });
  await assert.rejects(
    append({ ...base(second.id, "asset-b"), eventType: "REGISTERED" }),
    /CLEANUP_OPERATION_ACTIVE/,
  );
  await assert.rejects(finalizeCleanupOperation({ client: prisma, operationId: first.id }), /not completed/);
  await completeAssetRow(base(first.id, "asset-a"));
  await append({ ...base(second.id, "asset-b"), eventType: "REGISTERED" });
  await completeAssetRow(base(second.id, "asset-b"));
});

test("a resumed candidate cannot move the operation to rollback-required from historical failure", async () => {
  const approvedCandidates = candidates("asset-resumed");
  const operation = await register(artifactFor(approvedCandidates, { maxCleanupUnits: 1 }));
  operationIds.push(operation.id);
  const base = { client: prisma, operationId: operation.id, candidateType: "ASSET_ROW", candidateIdentity: "asset-resumed" };
  await append({ ...base, eventType: "REGISTERED" });
  await append({ ...base, eventType: "FAILED", errorCode: "TRANSIENT" });
  await append({ ...base, eventType: "RESUME_REQUESTED" });
  await assert.rejects(
    markCleanupOperationRollbackRequired({ client: prisma, operationId: operation.id }),
    /currently failed/,
  );
  await completeAssetRow(base);
});

test("a failed candidate explicitly fences the operation for rollback", async () => {
  const approvedCandidates = candidates("asset-failed");
  const operation = await register(artifactFor(approvedCandidates, { maxCleanupUnits: 1 }));
  operationIds.push(operation.id);
  const base = { client: prisma, operationId: operation.id, candidateType: "ASSET_ROW", candidateIdentity: "asset-failed" };
  await append({ ...base, eventType: "REGISTERED" });
  await append({ ...base, eventType: "FAILED", errorCode: "DELETE_UNCERTAIN" });
  await markCleanupOperationRollbackRequired({ client: prisma, operationId: operation.id });
  assert.equal(
    (await prisma.assetCleanupOperation.findUnique({ where: { id: operation.id } })).status,
    "ROLLBACK_REQUIRED",
  );
  await assert.rejects(
    append({ ...base, eventType: "RESUME_REQUESTED" }),
    /not running|not appendable/,
  );
});
