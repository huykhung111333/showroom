import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { localStorageProvider } from "../src/lib/storageProviders/localStorageProvider.js";

test("local cleanup quarantine creates an immutable exact-key copy and preserves the source", async (t) => {
  const operationId = randomUUID();
  const sourceKey = `models/cleanup-${operationId}.glb`;
  const quarantineKey = `cleanup-quarantine/${operationId}/${sourceKey}`;
  const body = Buffer.from("cleanup quarantine proof");
  t.after(async () => {
    await localStorageProvider.deleteObject(quarantineKey);
    await localStorageProvider.deleteObject(sourceKey);
  });

  await localStorageProvider.putObject(sourceKey, body, "model/gltf-binary", { ifNoneMatch: true });
  const sourceIdentity = await localStorageProvider.inspect(sourceKey);
  const result = await localStorageProvider.quarantineObject(sourceKey, quarantineKey, { sourceIdentity });

  assert.equal(await localStorageProvider.exists(sourceKey), true);
  assert.equal(await localStorageProvider.exists(quarantineKey), true);
  assert.equal(result.checksum, `sha256:${createHash("sha256").update(body).digest("hex")}`);
  assert.equal(result.sizeBytes, body.length);
  await assert.rejects(
    localStorageProvider.quarantineObject(sourceKey, quarantineKey, { sourceIdentity }),
    /already exists/i,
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
    localStorageProvider.quarantineObject(
      sourceKey,
      `cleanup-quarantine/${operationId}/${sourceKey}`,
      { sourceIdentity: { ...sourceIdentity, sizeBytes: sourceIdentity.sizeBytes + 1 } },
    ),
    /source identity/,
  );
});
