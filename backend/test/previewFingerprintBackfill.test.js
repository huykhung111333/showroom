import assert from "node:assert/strict";
import { test } from "node:test";
import {
  backfillPreviewSourceFingerprints,
  parsePreviewFingerprintBackfillOptions,
} from "../scripts/backfillPreviewSourceFingerprints.js";

const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);

test("preview fingerprint backfill is dry-run by default and includes READY MODEL/HDR sources", async () => {
  let query = null;
  const options = parsePreviewFingerprintBackfillOptions(["--limit=2"]);
  const report = await backfillPreviewSourceFingerprints(options, {
    prisma: {
      asset: {
        findMany: async (input) => {
          query = input;
          return [{ id: "model-a" }, { id: "hdr-b" }];
        },
      },
    },
  });

  assert.equal(options.execute, false);
  assert.deepEqual(query, {
    where: {
      kind: { in: ["MODEL", "HDR"] },
      status: "READY",
      contentSha256: null,
    },
    orderBy: { id: "asc" },
    take: 2,
  });
  assert.deepEqual(report, { mode: "dry-run", scanned: 2, wouldHash: 2, hashed: 0, skipped: 0, errors: [] });
});

test("preview fingerprint backfill hashes each source and writes only if it is unchanged", async () => {
  const updateCalls = [];
  const report = await backfillPreviewSourceFingerprints(
    parsePreviewFingerprintBackfillOptions(["--execute", "--asset-id=hdr-b"]),
    {
      prisma: {
        asset: {
          findMany: async () => [
            { id: "model-a", key: "models/a.glb", kind: "MODEL", sizeBytes: 3n },
            { id: "hdr-b", key: "environments/b.hdr", kind: "HDR", sizeBytes: 4n },
          ],
          updateMany: async (input) => {
            updateCalls.push(input);
            return { count: 1 };
          },
        },
      },
      storage: {
        hashObject: async (key) => ({ sha256: key.endsWith(".hdr") ? SHA_B : SHA_A }),
      },
    },
  );

  assert.equal(report.hashed, 2);
  assert.equal(report.skipped, 0);
  assert.deepEqual(updateCalls, [
    {
      where: { id: "model-a", key: "models/a.glb", sizeBytes: 3n, status: "READY", contentSha256: null },
      data: { contentSha256: SHA_A },
    },
    {
      where: { id: "hdr-b", key: "environments/b.hdr", sizeBytes: 4n, status: "READY", contentSha256: null },
      data: { contentSha256: SHA_B },
    },
  ]);
});

test("preview fingerprint backfill rejects unsafe limits", () => {
  assert.throws(
    () => parsePreviewFingerprintBackfillOptions(["--limit=251"]),
    /--limit must be 1\.\.250/,
  );
});
