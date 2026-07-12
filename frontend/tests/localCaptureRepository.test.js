import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { createLocalCaptureRecord, createLocalCaptureRepository } from "../src/admin/editor/localCaptureRepository.js";

function fakeUrlManager() {
  let counter = 0;
  const revoked = [];
  return {
    revoked,
    create: (blob) => `blob:fake-${blob.__id ?? ++counter}`,
    revoke: (url) => revoked.push(url),
  };
}

describe("createLocalCaptureRecord", () => {
  it("builds a record with size derived from the blob", () => {
    const record = createLocalCaptureRecord("local-1", { size: 42 }, "shot.png");
    assert.equal(record.id, "local-1");
    assert.equal(record.name, "shot.png");
    assert.equal(record.size, 42);
    assert.ok(record.blob);
    assert.ok(Number.isFinite(record.createdAt));
  });
});

describe("createLocalCaptureRepository", () => {
  it("save() allocates an Object URL and returns it on the saved record", () => {
    const urlManager = fakeUrlManager();
    const repo = createLocalCaptureRepository(urlManager);
    const record = createLocalCaptureRecord("local-1", { size: 10 }, "a.png");

    const saved = repo.save(record);

    assert.equal(saved.id, "local-1");
    assert.match(saved.objectUrl, /^blob:fake-/);
  });

  it("get() returns the same objectUrl as save() for an existing record", () => {
    const repo = createLocalCaptureRepository(fakeUrlManager());
    const saved = repo.save(createLocalCaptureRecord("local-1", { size: 10 }, "a.png"));

    const fetched = repo.get("local-1");

    assert.equal(fetched.objectUrl, saved.objectUrl);
    assert.equal(fetched.id, "local-1");
  });

  it("get() returns null for an id that was never saved", () => {
    const repo = createLocalCaptureRepository(fakeUrlManager());
    assert.equal(repo.get("missing"), null);
  });

  it("delete() revokes the Object URL and makes the record unreachable", () => {
    const urlManager = fakeUrlManager();
    const repo = createLocalCaptureRepository(urlManager);
    const saved = repo.save(createLocalCaptureRecord("local-1", { size: 10 }, "a.png"));

    repo.delete("local-1");

    assert.equal(repo.get("local-1"), null);
    assert.deepEqual(urlManager.revoked, [saved.objectUrl]);
  });

  it("delete() on a never-saved id is a no-op, not a throw", () => {
    const repo = createLocalCaptureRepository(fakeUrlManager());
    assert.doesNotThrow(() => repo.delete("never-saved"));
  });

  it("revokeAll() revokes every active Object URL and clears every record", () => {
    const urlManager = fakeUrlManager();
    const repo = createLocalCaptureRepository(urlManager);
    const a = repo.save(createLocalCaptureRecord("a", { size: 1 }, "a.png"));
    const b = repo.save(createLocalCaptureRecord("b", { size: 1 }, "b.png"));

    repo.revokeAll();

    assert.deepEqual(new Set(urlManager.revoked), new Set([a.objectUrl, b.objectUrl]));
    assert.equal(repo.get("a"), null);
    assert.equal(repo.get("b"), null);
  });
});
