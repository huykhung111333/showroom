import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildR2LibraryManifest,
  collectR2LibrarySnapshot,
  computeR2LibraryManifestDigest,
  R2_LIBRARY_MANAGED_PREFIXES,
} from "../src/lib/r2LibraryManifest.js";

const SNAPSHOT_TIME = "2026-08-12T01:00:00.000Z";

function object(overrides = {}) {
  return {
    key: "models/chair.glb",
    sizeBytes: 42,
    sha256: "a".repeat(64),
    etag: "etag-chair",
    lastModified: "2026-08-12T00:59:00.000Z",
    contentType: "model/gltf-binary",
    metadata: {},
    ...overrides,
  };
}

test("buildR2LibraryManifest canonicalizes a complete snapshot and separates preview roles", () => {
  const manifest = buildR2LibraryManifest({
    generatedAt: SNAPSHOT_TIME,
    objects: [
      object({ key: "public/previews/models/chair.png", sizeBytes: 7, sha256: "b".repeat(64), etag: "etag-preview", contentType: "image/png" }),
      object({ key: "models/chair-copy.glb", etag: "etag-copy" }),
      object(),
    ],
  });

  assert.equal(manifest.complete, true);
  assert.deepEqual(manifest.objects.map((item) => item.key), [
    "models/chair-copy.glb",
    "models/chair.glb",
    "public/previews/models/chair.png",
  ]);
  assert.equal(manifest.objects[0].role, "CONTENT");
  assert.equal(manifest.objects[2].role, "PREVIEW");
  assert.deepEqual(manifest.exactDuplicateGroups, [{
    sha256: "a".repeat(64),
    sizeBytes: 42,
    keys: ["models/chair-copy.glb", "models/chair.glb"],
  }]);
  assert.match(computeR2LibraryManifestDigest(manifest), /^sha256:[a-f0-9]{64}$/);
});

test("buildR2LibraryManifest preserves HTTP metadata as part of the object identity", () => {
  const manifest = buildR2LibraryManifest({
    generatedAt: SNAPSHOT_TIME,
    objects: [object({
      httpMetadata: {
        cacheControl: "public, max-age=3600",
        contentDisposition: null,
        contentEncoding: "gzip",
        contentLanguage: "vi",
        expires: "2026-12-31T00:00:00.000Z",
      },
    })],
  });

  assert.deepEqual(manifest.objects[0].httpMetadata, {
    cacheControl: "public, max-age=3600",
    contentDisposition: null,
    contentEncoding: "gzip",
    contentLanguage: "vi",
    expires: "2026-12-31T00:00:00.000Z",
  });
});

test("buildR2LibraryManifest rejects unsafe or unknown namespace keys", () => {
  assert.throws(
    () => buildR2LibraryManifest({ generatedAt: SNAPSHOT_TIME, objects: [object({ key: "models/../chair.glb" })] }),
    /safe storage key/i,
  );
  assert.throws(
    () => buildR2LibraryManifest({ generatedAt: SNAPSHOT_TIME, objects: [object({ key: "misc/chair.glb" })] }),
    /managed namespace/i,
  );
});

test("buildR2LibraryManifest rejects a conflicting duplicate key instead of choosing an object identity", () => {
  assert.throws(
    () => buildR2LibraryManifest({
      generatedAt: SNAPSHOT_TIME,
      objects: [object(), object({ etag: "changed-etag", sha256: "c".repeat(64) })],
    }),
    /duplicate object key/i,
  );
});

test("managed R2 inventory prefixes are non-overlapping", () => {
  for (const prefix of R2_LIBRARY_MANAGED_PREFIXES) {
    assert.equal(
      R2_LIBRARY_MANAGED_PREFIXES.some((other) => other !== prefix && prefix.startsWith(other)),
      false,
      `${prefix} must not be covered by another managed listing prefix`,
    );
  }
});

test("collectR2LibrarySnapshot binds each streamed hash to stable pre/post object identity", async () => {
  const inspected = [];
  const provider = {
    async listObjectsPage(prefix) {
      assert.equal(prefix, "models/");
      return {
        objects: [
          { key: "models/chair.glb", size: 42 },
          { key: "models/chair-copy.glb", size: 42 },
        ],
        complete: true,
        nextCursor: null,
      };
    },
    async inspect(key) {
      inspected.push(key);
      return {
        key,
        sizeBytes: 42,
        etag: `etag-${key}`,
        mimeType: "model/gltf-binary",
        lastModified: "2026-08-12T00:59:00.000Z",
        metadata: { source: "legacy" },
      };
    },
    async hashObject(key, { expectedSizeBytes, maxBytes }) {
      assert.equal(expectedSizeBytes, 42);
      assert.equal(maxBytes, 100);
      return { sizeBytes: 42, sha256: "a".repeat(64) };
    },
  };

  const snapshot = await collectR2LibrarySnapshot({
    provider,
    prefixes: ["models/"],
    maxObjectBytes: 100,
    generatedAt: SNAPSHOT_TIME,
  });

  assert.equal(snapshot.complete, true);
  assert.deepEqual(snapshot.manifest.objects.map((item) => item.key), [
    "models/chair-copy.glb",
    "models/chair.glb",
  ]);
  assert.deepEqual(inspected.sort(), [
    "models/chair-copy.glb",
    "models/chair-copy.glb",
    "models/chair.glb",
    "models/chair.glb",
  ]);
});

test("collectR2LibrarySnapshot fails closed when an object changes during hashing", async () => {
  let reads = 0;
  const provider = {
    async listObjectsPage() {
      return { objects: [{ key: "models/chair.glb", size: 42 }], complete: true, nextCursor: null };
    },
    async inspect(key) {
      reads += 1;
      return {
        key,
        sizeBytes: reads === 1 ? 42 : 43,
        etag: reads === 1 ? "before" : "after",
        mimeType: "model/gltf-binary",
        lastModified: "2026-08-12T00:59:00.000Z",
        metadata: {},
      };
    },
    async hashObject() {
      return { sizeBytes: 42, sha256: "a".repeat(64) };
    },
  };

  await assert.rejects(
    () => collectR2LibrarySnapshot({ provider, prefixes: ["models/"], maxObjectBytes: 100 }),
    /identity changed/i,
  );
});

test("collectR2LibrarySnapshot accepts native storage timestamps without changing manifest canonicalization", async () => {
  const provider = {
    async listObjectsPage() {
      return { objects: [{ key: "models/chair.glb", size: 42 }], complete: true, nextCursor: null };
    },
    async inspect(key) {
      return {
        key,
        sizeBytes: 42,
        etag: "etag-chair",
        mimeType: "model/gltf-binary",
        lastModified: new Date("2026-08-12T00:59:00.000Z"),
        metadata: {},
      };
    },
    async hashObject() {
      return { sizeBytes: 42, sha256: "a".repeat(64) };
    },
  };

  const snapshot = await collectR2LibrarySnapshot({
    provider,
    prefixes: ["models/"],
    maxObjectBytes: 100,
    generatedAt: SNAPSHOT_TIME,
  });

  assert.equal(snapshot.manifest.objects[0].lastModified, "2026-08-12T00:59:00.000Z");
});
