import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.NODE_ENV = "test";

const [{ default: prisma }, {
  appendCleanupJournalEvent,
  finalizeCleanupOperation,
  markCleanupOperationRollbackRequired,
  registerCleanupOperation,
}] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/assetCleanupJournalStore.js"),
]);
const { withAssetPresignLease } = await import("../src/lib/assetCleanupMaintenance.js");

const operationIds = [];

before(async () => {
  await prisma.assetCleanupBarrier.updateMany({ data: { notBefore: new Date(0) } });
});

after(async () => {
  await prisma.assetCleanupJournalEvent.deleteMany({ where: { operationId: { in: operationIds } } });
  await prisma.assetCleanupCandidate.deleteMany({ where: { operationId: { in: operationIds } } });
  await prisma.assetCleanupOperation.deleteMany({ where: { id: { in: operationIds } } });
  await prisma.$disconnect();
});

function approval(overrides = {}) {
  return {
    manifestId: randomUUID(),
    manifestDigest: `sha256:${"a".repeat(64)}`,
    inventoryDigest: `sha256:${"b".repeat(64)}`,
    targetEnvironment: "staging",
    executionMode: "CANARY",
    maxCleanupUnits: 1,
    approverIdentity: "release-approver",
    executorIdentity: "release-executor",
    executableDigest: `sha256:${"c".repeat(64)}`,
    ...overrides,
  };
}

function candidates(...identities) {
  return identities.map((candidateIdentity) => ({ candidateType: "ASSET_ROW", candidateIdentity }));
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
  const input = approval();
  const approvedCandidates = candidates("asset-1");
  const first = await registerCleanupOperation({ client: prisma, approval: input, candidates: approvedCandidates });
  operationIds.push(first.id);
  const second = await registerCleanupOperation({ client: prisma, approval: input, candidates: approvedCandidates });
  assert.equal(second.id, first.id);

  await assert.rejects(
    registerCleanupOperation({ client: prisma, approval: { ...input, inventoryDigest: `sha256:${"d".repeat(64)}` }, candidates: approvedCandidates }),
    /approval does not match/,
  );
  await assert.rejects(
    registerCleanupOperation({ client: prisma, approval: input, candidates: candidates("asset-2") }),
    /candidates do not match/,
  );
  await assert.rejects(
    registerCleanupOperation({ client: prisma, approval: input, candidates: candidates("asset-1", "asset-2") }),
    /maxCleanupUnits/,
  );
});

test("production registration requires separate approver and executor identities", async () => {
  await assert.rejects(
    registerCleanupOperation({
      client: prisma,
      approval: approval({ targetEnvironment: "production", approverIdentity: "same", executorIdentity: "same" }),
      candidates: candidates("asset-production"),
    }),
    /separate approver and executor/,
  );
});

test("journal append persists only valid ordered transitions", async () => {
  const operation = await registerCleanupOperation({ client: prisma, approval: approval(), candidates: [{ candidateType: "FINAL_OBJECT", candidateIdentity: "models/missing.glb" }] });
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
  await finalizeCleanupOperation({ client: prisma, operationId: operation.id });
  assert.equal((await prisma.assetCleanupOperation.findUnique({ where: { id: operation.id } })).status, "COMPLETED");
});

test("cleanup activation rejects an issued lease until its full TTL and grace drain", async () => {
  const operation = await registerCleanupOperation({ client: prisma, approval: approval(), candidates: candidates("asset-lock-proof") });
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
  const operation = await registerCleanupOperation({ client: prisma, approval: approval(), candidates: candidates("asset-drain-proof") });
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

test("only one cleanup operation can run and finalization requires every approved candidate", async () => {
  const first = await registerCleanupOperation({ client: prisma, approval: approval(), candidates: candidates("asset-a") });
  const second = await registerCleanupOperation({ client: prisma, approval: approval(), candidates: candidates("asset-b") });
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

test("a failed candidate explicitly fences the operation for rollback", async () => {
  const operation = await registerCleanupOperation({ client: prisma, approval: approval(), candidates: candidates("asset-failed") });
  operationIds.push(operation.id);
  const base = { client: prisma, operationId: operation.id, candidateType: "ASSET_ROW", candidateIdentity: "asset-failed" };
  await append({ ...base, eventType: "REGISTERED" });
  await append({ ...base, eventType: "FAILED", errorCode: "DELETE_UNCERTAIN" });
  await markCleanupOperationRollbackRequired({ client: prisma, operationId: operation.id });
  assert.equal(
    (await prisma.assetCleanupOperation.findUnique({ where: { id: operation.id } })).status,
    "ROLLBACK_REQUIRED",
  );
});
