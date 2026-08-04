import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";

process.env.NODE_ENV = "test";

const [{ default: prisma }, {
  appendCleanupJournalEvent,
  registerCleanupOperation,
}] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/assetCleanupJournalStore.js"),
]);
const { withAssetPresignLease } = await import("../src/lib/assetCleanupMaintenance.js");

const operationIds = [];

after(async () => {
  await prisma.assetCleanupJournalEvent.deleteMany({ where: { operationId: { in: operationIds } } });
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

test("operation registration is exact-idempotent and rejects approval drift", async () => {
  const input = approval();
  const first = await registerCleanupOperation({ client: prisma, approval: input });
  operationIds.push(first.id);
  const second = await registerCleanupOperation({ client: prisma, approval: input });
  assert.equal(second.id, first.id);

  await assert.rejects(
    registerCleanupOperation({ client: prisma, approval: { ...input, inventoryDigest: `sha256:${"d".repeat(64)}` } }),
    /approval does not match/,
  );
});

test("production registration requires separate approver and executor identities", async () => {
  await assert.rejects(
    registerCleanupOperation({
      client: prisma,
      approval: approval({ targetEnvironment: "production", approverIdentity: "same", executorIdentity: "same" }),
    }),
    /separate approver and executor/,
  );
});

test("journal append persists only valid ordered transitions", async () => {
  const operation = await registerCleanupOperation({ client: prisma, approval: approval() });
  operationIds.push(operation.id);
  const base = {
    client: prisma,
    operationId: operation.id,
    candidateType: "FINAL_OBJECT",
    candidateIdentity: "models/missing.glb",
  };

  for (const eventType of ["REGISTERED", "PRECONDITIONS_VERIFIED", "QUARANTINE_VERIFIED"]) {
    await appendCleanupJournalEvent({ ...base, eventType, evidenceDigest: `sha256:${"e".repeat(64)}` });
  }
  await assert.rejects(
    appendCleanupJournalEvent({ ...base, eventType: "COMPLETED" }),
    /STORAGE_DELETE_VERIFIED/,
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
    appendCleanupJournalEvent({
      client: prisma,
      operationId: operation.id,
      candidateType: "STAGING_OBJECT",
      candidateIdentity: "uploads/missing.bin",
      eventType: "PRECONDITIONS_VERIFIED",
    }),
    /evidence digest/,
  );
  await prisma.assetCleanupOperation.update({
    where: { id: operation.id },
    data: { status: "COMPLETED", completedAt: new Date() },
  });
});

test("cleanup activation rejects an issued lease until its full TTL and grace drain", async () => {
  const operation = await registerCleanupOperation({ client: prisma, approval: approval() });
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

  const activate = () => appendCleanupJournalEvent({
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
});
