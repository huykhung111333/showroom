import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { createLocalCleanupEvidenceStore } from "../src/lib/assetCleanupEvidenceStore.js";

test("local cleanup evidence is create-only, digested, and read back", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "showroom-cleanup-evidence-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const store = createLocalCleanupEvidenceStore({ root, environment: "local" });
  const operationId = randomUUID();
  const recordId = randomUUID();
  const result = await store.append({
    operationId,
    recordId,
    recordType: "JOURNAL_EVENT",
    payload: { eventType: "REGISTERED", candidateIdentity: "asset-1" },
  });

  assert.match(result.digest, /^sha256:[a-f0-9]{64}$/);
  const stored = JSON.parse(await readFile(result.path, "utf8"));
  assert.equal(stored.digest, result.digest);
  assert.equal(stored.schemaVersion, 2);
  assert.equal(stored.environment, "local");
  assert.deepEqual(stored.payload, { candidateIdentity: "asset-1", eventType: "REGISTERED" });
  assert.deepEqual(await store.append({
    operationId,
    recordId,
    recordType: "JOURNAL_EVENT",
    payload: { eventType: "REGISTERED", candidateIdentity: "asset-1" },
  }), result);
  const stagingStore = createLocalCleanupEvidenceStore({ root, environment: "staging" });
  await assert.rejects(
    stagingStore.append({
      operationId,
      recordId,
      recordType: "JOURNAL_EVENT",
      payload: { eventType: "REGISTERED", candidateIdentity: "asset-1" },
    }),
    /idempotency conflict/i,
  );
  await assert.rejects(
    store.append({ operationId, recordId, recordType: "JOURNAL_EVENT", payload: {} }),
    /idempotency conflict/i,
  );
});

test("local evidence store stays outside the repository and rejects production or sensitive payloads", async (t) => {
  const externalRoot = await mkdtemp(path.join(tmpdir(), "showroom-cleanup-evidence-policy-"));
  t.after(() => rm(externalRoot, { recursive: true, force: true }));
  assert.throws(
    () => createLocalCleanupEvidenceStore({ root: path.resolve("evidence"), environment: "local" }),
    /outside the repository/,
  );
  assert.throws(
    () => createLocalCleanupEvidenceStore({ root: externalRoot, environment: "production" }),
    /not a production authority/,
  );
  assert.throws(
    () => createLocalCleanupEvidenceStore({ root: externalRoot }),
    /not a production authority/,
  );
  assert.throws(
    () => createLocalCleanupEvidenceStore({ root: externalRoot, environment: "prod" }),
    /not a production authority/,
  );
  const store = createLocalCleanupEvidenceStore({ root: externalRoot, environment: "staging" });
  await assert.rejects(
    store.append({
      operationId: randomUUID(),
      recordId: randomUUID(),
      recordType: "JOURNAL_EVENT",
      payload: { presignedUrl: "https://secret.invalid" },
    }),
    /sensitive/,
  );
  await assert.rejects(
    store.append({
      operationId: randomUUID(),
      recordId: randomUUID(),
      recordType: "RESULT",
      payload: { values: [1, , 3] },
    }),
    /sparse arrays/,
  );
});
