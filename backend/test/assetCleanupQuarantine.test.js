import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { QUARANTINE_DIRECTORY, STORAGE_DIRECTORY, localStorageProvider } from "../src/lib/storageProviders/localStorageProvider.js";
import path from "node:path";
import { access, readFile, utimes, writeFile } from "node:fs/promises";

test("local cleanup quarantine creates an immutable exact-key copy and preserves the source", async (t) => {
  const operationId = randomUUID();
  const sourceKey = `models/cleanup-${operationId}.glb`;
  const quarantineKey = `cleanup-quarantine/${operationId}/${sourceKey}`;
  const body = Buffer.from("cleanup quarantine proof");
  t.after(async () => {
    await localStorageProvider.deleteObject(quarantineKey, { allowCleanupQuarantine: true });
    await localStorageProvider.deleteObject(sourceKey);
  });

  await localStorageProvider.putObject(sourceKey, body, "model/gltf-binary", { ifNoneMatch: true });
  const sourceIdentity = await localStorageProvider.inspect(sourceKey);

  assert.throws(
    () => localStorageProvider.resolvePublicUrl(quarantineKey, { protocol: "http", get: () => "localhost" }),
    /private/i,
  );
  await assert.rejects(
    localStorageProvider.putObject(quarantineKey, body, "model/gltf-binary"),
    /quarantine writes/i,
  );
  await assert.rejects(localStorageProvider.deleteObject(quarantineKey), /explicit authorization/i);
  const result = await localStorageProvider.quarantineObject(sourceKey, quarantineKey, { sourceIdentity });

  assert.equal(await localStorageProvider.exists(sourceKey), true);
  assert.equal(await localStorageProvider.exists(quarantineKey), true);
  await assert.doesNotReject(access(path.join(QUARANTINE_DIRECTORY, operationId, sourceKey)));
  await assert.rejects(access(path.join(STORAGE_DIRECTORY, quarantineKey)));
  assert.equal(result.checksum, `sha256:${createHash("sha256").update(body).digest("hex")}`);
  assert.equal(result.sizeBytes, body.length);
  assert.deepEqual(
    await localStorageProvider.quarantineObject(sourceKey, quarantineKey, { sourceIdentity }),
    result,
  );
  const privatePath = path.join(QUARANTINE_DIRECTORY, operationId, sourceKey);
  const conflictingBody = Buffer.alloc(body.length, 0x78);
  await writeFile(privatePath, conflictingBody);
  await assert.rejects(
    localStorageProvider.quarantineObject(sourceKey, quarantineKey, { sourceIdentity }),
    /already exists/i,
  );
  assert.deepEqual(await readFile(privatePath), conflictingBody);
});

test("local quarantine rejects same-size source replacement even when mtime is preserved", async (t) => {
  const operationId = randomUUID();
  const sourceKey = `models/cleanup-${operationId}.glb`;
  const quarantineKey = `cleanup-quarantine/${operationId}/${sourceKey}`;
  t.after(async () => {
    await localStorageProvider.deleteObject(quarantineKey, { allowCleanupQuarantine: true });
    await localStorageProvider.deleteObject(sourceKey);
  });
  await localStorageProvider.putObject(sourceKey, Buffer.from("first!"), "model/gltf-binary", { ifNoneMatch: true });
  const identity = await localStorageProvider.inspect(sourceKey);
  await writeFile(path.join(STORAGE_DIRECTORY, sourceKey), Buffer.from("second"));
  await utimes(path.join(STORAGE_DIRECTORY, sourceKey), identity.lastModified, identity.lastModified);
  await assert.rejects(
    localStorageProvider.quarantineObject(sourceKey, quarantineKey, { sourceIdentity: identity }),
    /source identity/,
  );
});

test("local cleanup quarantine rejects non-private destinations and source identity drift", async (t) => {
  const operationId = randomUUID();
  const sourceKey = `models/cleanup-${operationId}.glb`;
  const body = Buffer.from("source");
  t.after(() => localStorageProvider.deleteObject(sourceKey));
  await localStorageProvider.putObject(sourceKey, body, "model/gltf-binary", { ifNoneMatch: true });
  const sourceIdentity = await localStorageProvider.inspect(sourceKey);

  await assert.rejects(
    localStorageProvider.quarantineObject(sourceKey, `models/not-private-${operationId}.glb`, { sourceIdentity }),
    /quarantine destination/,
  );
  await assert.rejects(
    localStorageProvider.quarantineObject(sourceKey, `Cleanup-Quarantine/${operationId}/${sourceKey}`, { sourceIdentity }),
    /quarantine destination/,
  );
  await assert.rejects(
    localStorageProvider.quarantineObject(sourceKey, `cleanup-quarantine/${operationId}/models/wrong.glb`, { sourceIdentity }),
    /quarantine destination/,
  );
  await assert.rejects(
    localStorageProvider.promoteObject(sourceKey, `cleanup-quarantine/${operationId}/${sourceKey}`),
    /quarantine writes/i,
  );
  assert.throws(
    () => localStorageProvider.resolvePublicUrl(`Cleanup-Quarantine/${operationId}/${sourceKey}`, { protocol: "http", get: () => "localhost" }),
    /private/i,
  );
  await assert.rejects(
    localStorageProvider.quarantineObject(
      sourceKey,
      `cleanup-quarantine/${operationId}/${sourceKey}`,
      { sourceIdentity: { ...sourceIdentity, sizeBytes: sourceIdentity.sizeBytes + 1 } },
    ),
    /source identity/,
  );
});
