import assert from "node:assert/strict";
import { test } from "node:test";

import {
  extractEtag,
  findPotentialDuplicateAssets,
  scanDuplicateAssets,
} from "../src/lib/assetDedup.js";
import { safeFindDuplicates } from "../src/lib/uploadService.js";

// These are pure-logic unit tests with an injected fake client. They cover the
// guards, mapping/sort shape, grouping, truncation, and the best-effort
// error-swallow. The JSON-path `metadata.path:["etag"]` query is proven against
// real PostgreSQL in uploads.integration.test.js — a fake client cannot prove
// the query executes, only that we build/consume the result correctly.

function fakeClient(rows, { onFindMany } = {}) {
  let lastArgs = null;
  return {
    calls: 0,
    getLastArgs: () => lastArgs,
    asset: {
      findMany: async (args) => {
        lastArgs = args;
        if (onFindMany) onFindMany(args);
        return rows;
      },
    },
  };
}

test("extractEtag returns the metadata etag only when it is a non-empty string", () => {
  assert.equal(extractEtag({ metadata: { etag: "abc" } }), "abc");
  assert.equal(extractEtag({ metadata: { etag: "" } }), null);
  assert.equal(extractEtag({ metadata: {} }), null);
  assert.equal(extractEtag({}), null);
  assert.equal(extractEtag(null), null);
});

test("findPotentialDuplicateAssets short-circuits without querying when etag or kind is missing", async () => {
  let called = false;
  const client = fakeClient([], { onFindMany: () => { called = true; } });

  assert.deepEqual(await findPotentialDuplicateAssets(client, { kind: "MODEL", etag: null }), []);
  assert.deepEqual(await findPotentialDuplicateAssets(client, { kind: null, etag: "abc" }), []);
  assert.equal(called, false, "no DB query when the fingerprint is unusable");
});

test("findPotentialDuplicateAssets maps rows to the advisory candidate shape", async () => {
  const client = fakeClient([
    { id: "a1", key: "models/a.glb", createdAt: new Date("2026-01-01"), tags: [{ tag: "CAPTURE" }] },
  ]);
  const result = await findPotentialDuplicateAssets(client, {
    organizationId: "org-1",
    kind: "MODEL",
    etag: "abc",
    sizeBytes: 12n,
    excludeId: "self",
  });
  assert.deepEqual(result, [
    { id: "a1", key: "models/a.glb", createdAt: new Date("2026-01-01"), tags: ["CAPTURE"] },
  ]);
  const args = client.getLastArgs();
  assert.equal(args.where.organizationId, "org-1");
  assert.equal(args.where.status, "READY");
  assert.equal(args.where.deletedAt, null);
  assert.deepEqual(args.where.id, { not: "self" });
  assert.deepEqual(args.where.metadata, { path: ["etag"], equals: "abc" });
});

test("safeFindDuplicates swallows lookup errors and returns an empty list", async () => {
  const throwingClient = {
    asset: {
      findMany: async () => {
        throw new Error("db exploded");
      },
    },
  };
  const asset = {
    id: "x",
    kind: "MODEL",
    organizationId: null,
    sizeBytes: 12n,
    status: "READY",
    metadata: { etag: "abc" },
  };
  assert.deepEqual(await safeFindDuplicates(asset, throwingClient), []);
});

test("scanDuplicateAssets groups by (kind, sizeBytes, etag), drops singletons and etag-less rows", async () => {
  const rows = [
    { id: "1", key: "k1", kind: "MODEL", sizeBytes: 10n, metadata: { etag: "e1" }, createdAt: new Date("2026-01-01") },
    { id: "2", key: "k2", kind: "MODEL", sizeBytes: 10n, metadata: { etag: "e1" }, createdAt: new Date("2026-01-02") },
    { id: "3", key: "k3", kind: "IMAGE", sizeBytes: 10n, metadata: { etag: "e1" }, createdAt: new Date("2026-01-03") }, // different kind → own bucket, singleton
    { id: "4", key: "k4", kind: "MODEL", sizeBytes: 99n, metadata: { etag: "e1" }, createdAt: new Date("2026-01-04") }, // different size → own bucket, singleton
    { id: "5", key: "k5", kind: "MODEL", sizeBytes: 10n, metadata: {}, createdAt: new Date("2026-01-05") }, // no etag → skipped
  ];
  const client = fakeClient(rows);
  const { groups, scannedCount, truncated } = await scanDuplicateAssets(client, { limit: 100 });

  assert.equal(scannedCount, 5);
  assert.equal(truncated, false);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0], {
    kind: "MODEL",
    sizeBytes: 10,
    etag: "e1",
    count: 2,
    members: [
      { id: "1", key: "k1", createdAt: new Date("2026-01-01") },
      { id: "2", key: "k2", createdAt: new Date("2026-01-02") },
    ],
  });
});

test("scanDuplicateAssets reports truncation via take: limit + 1 and never exposes metadata in members", async () => {
  const rows = [
    { id: "1", key: "k1", kind: "MODEL", sizeBytes: 10n, metadata: { etag: "e1" }, createdAt: new Date("2026-01-01") },
    { id: "2", key: "k2", kind: "MODEL", sizeBytes: 10n, metadata: { etag: "e1" }, createdAt: new Date("2026-01-02") },
    { id: "3", key: "k3", kind: "MODEL", sizeBytes: 10n, metadata: { etag: "e1" }, createdAt: new Date("2026-01-03") },
  ];
  const client = fakeClient(rows);
  const { groups, scannedCount, truncated } = await scanDuplicateAssets(client, { limit: 2 });

  assert.equal(client.getLastArgs().take, 3, "queries limit + 1 to detect truncation");
  assert.equal(truncated, true);
  assert.equal(scannedCount, 2, "only the first `limit` rows are scanned");
  assert.equal(groups[0].count, 2);
  for (const member of groups[0].members) {
    assert.deepEqual(Object.keys(member).sort(), ["createdAt", "id", "key"]);
  }
});
