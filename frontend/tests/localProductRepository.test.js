import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  createLocalProductRecord,
  buildLocalProductRepository,
} from "../src/showroom-v2/editor/localProductRepository.js";

// --- In-memory IDB mock ---

function makeInMemoryDb() {
  const stores = {};

  function makeStore(storeName) {
    if (!stores[storeName]) stores[storeName] = new Map();
    return {
      put(value) {
        // Store reference directly — blobs contain functions that structuredClone rejects
        stores[storeName].set(value.id, value);
        return makeRequest(undefined);
      },
      getAll() {
        return makeRequest([...stores[storeName].values()]);
      },
      delete(key) {
        stores[storeName].delete(key);
        return makeRequest(undefined);
      },
      clear() {
        stores[storeName].clear();
        return makeRequest(undefined);
      },
    };
  }

  function makeRequest(result) {
    const req = {};
    queueMicrotask(() => { req.result = result; req.onsuccess?.(); });
    return req;
  }

  function makeTx(storeName) {
    return { objectStore: () => makeStore(storeName) };
  }

  return {
    transaction: (name) => makeTx(name),
    objectStoreNames: { contains: () => true },
  };
}

function makeUrlManager() {
  let seq = 0;
  const active = new Map();
  const revoked = new Set();
  return {
    create(blob) {
      const url = `blob:local-${seq++}`;
      active.set(url, blob);
      return url;
    },
    revoke(url) {
      active.delete(url);
      revoked.add(url);
    },
    active,
    revoked,
  };
}

function makeBlob(size = 100) {
  return { size, arrayBuffer: () => Promise.resolve(new ArrayBuffer(size)) };
}

// --- Tests ---

describe("createLocalProductRecord", () => {
  it("creates a record with the supplied id", () => {
    const blob = makeBlob();
    const rec = createLocalProductRecord("local-1", blob, "cube.glb");
    assert.equal(rec.id, "local-1");
    assert.equal(rec.name, "cube.glb");
    assert.equal(rec.size, 100);
    assert.equal(rec.blob, blob);
    assert.equal(rec.objectUrl, null);
    assert.ok(typeof rec.createdAt === "number");
  });

  it("stores blob size from the blob, not a separate arg", () => {
    const blob = makeBlob(512);
    const rec = createLocalProductRecord("local-2", blob, "model.glb");
    assert.equal(rec.size, 512);
  });
});

describe("buildLocalProductRepository", () => {
  it("save allocates an Object URL and persists the record", async () => {
    const db = makeInMemoryDb();
    const urls = makeUrlManager();
    const repo = buildLocalProductRepository(db, urls);

    const blob = makeBlob();
    const rec = createLocalProductRecord("local-a", blob, "a.glb");
    const saved = await repo.save(rec);

    assert.ok(saved.objectUrl?.startsWith("blob:"));
    assert.equal(urls.active.size, 1);
    assert.equal(urls.revoked.size, 0);
  });

  it("loadAll recreates Object URLs for persisted records", async () => {
    const db = makeInMemoryDb();
    const urls = makeUrlManager();
    const repo = buildLocalProductRepository(db, urls);

    const blob = makeBlob();
    const rec = createLocalProductRecord("local-b", blob, "b.glb");
    await repo.save(rec);

    // Fresh repo instance over same DB, fresh URL manager (simulates page reload)
    const urls2 = makeUrlManager();
    const repo2 = buildLocalProductRepository(db, urls2);
    const all = await repo2.loadAll();

    assert.equal(all.length, 1);
    assert.ok(all[0].objectUrl?.startsWith("blob:"));
    assert.equal(urls2.active.size, 1);
  });

  it("loadAll reuses existing URL when record was already allocated", async () => {
    const db = makeInMemoryDb();
    const urls = makeUrlManager();
    const repo = buildLocalProductRepository(db, urls);

    const blob = makeBlob();
    const rec = createLocalProductRecord("local-c", blob, "c.glb");
    const saved = await repo.save(rec);

    // Load all on the SAME repo — should reuse the URL, not allocate a new one
    const all = await repo.loadAll();
    assert.equal(all[0].objectUrl, saved.objectUrl);
    assert.equal(urls.active.size, 1); // still just one
  });

  it("delete removes from DB and revokes the Object URL", async () => {
    const db = makeInMemoryDb();
    const urls = makeUrlManager();
    const repo = buildLocalProductRepository(db, urls);

    const rec = createLocalProductRecord("local-d", makeBlob(), "d.glb");
    const saved = await repo.save(rec);
    await repo.delete("local-d");

    assert.equal(urls.active.size, 0);
    assert.ok(urls.revoked.has(saved.objectUrl));

    const all = await repo.loadAll();
    assert.equal(all.length, 0);
  });

  it("clearAll removes all records and revokes all URLs", async () => {
    const db = makeInMemoryDb();
    const urls = makeUrlManager();
    const repo = buildLocalProductRepository(db, urls);

    await repo.save(createLocalProductRecord("local-e1", makeBlob(), "e1.glb"));
    await repo.save(createLocalProductRecord("local-e2", makeBlob(), "e2.glb"));
    assert.equal(urls.active.size, 2);

    await repo.clearAll();
    assert.equal(urls.active.size, 0);
    assert.equal(urls.revoked.size, 2);

    const all = await repo.loadAll();
    assert.equal(all.length, 0);
  });

  it("revokeAll revokes all URLs without touching DB", async () => {
    const db = makeInMemoryDb();
    const urls = makeUrlManager();
    const repo = buildLocalProductRepository(db, urls);

    await repo.save(createLocalProductRecord("local-f", makeBlob(), "f.glb"));
    repo.revokeAll();

    assert.equal(urls.active.size, 0);
    assert.equal(urls.revoked.size, 1);

    // DB records still exist
    const urls2 = makeUrlManager();
    const repo2 = buildLocalProductRepository(db, urls2);
    const all = await repo2.loadAll();
    assert.equal(all.length, 1);
  });

  it("delete on non-existent id does not throw", async () => {
    const db = makeInMemoryDb();
    const urls = makeUrlManager();
    const repo = buildLocalProductRepository(db, urls);
    await assert.doesNotReject(() => repo.delete("never-saved"));
  });
});
