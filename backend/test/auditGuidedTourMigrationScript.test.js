import assert from "node:assert/strict";
import test from "node:test";

import {
  parseAuditArgs,
  runGuidedTourMigrationAudit,
} from "../scripts/auditGuidedTourMigration.js";

test("requires an explicit supported target environment", () => {
  assert.throws(() => parseAuditArgs([]), /--environment/);
  assert.throws(() => parseAuditArgs(["--environment", "production"]), /--allow-production-read/);
  assert.deepEqual(parseAuditArgs(["--environment", "local"]), { environment: "local", allowProductionRead: false });
  assert.deepEqual(
    parseAuditArgs(["--environment=production", "--allow-production-read"]),
    { environment: "production", allowProductionRead: true },
  );
});

test("audits draft and published snapshots without invoking a write method", async () => {
  const calls = [];
  const prisma = {
    product: {
      findMany: async (query) => {
        calls.push(query);
        return [
          {
            id: "product-1",
            draft: {
              configSnapshot: {
                hotspots: [{ localId: "hs-1" }],
                tour: { steps: [{ localId: "ts-1", hotspotId: "hs-1", cameraPosition: [0, 1, 3], cameraTarget: [0, 0, 0] }] },
              },
            },
            publishedConfig: { configSnapshot: { hotspots: [] } },
          },
        ];
      },
    },
  };

  const report = await runGuidedTourMigrationAudit(prisma);

  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], {
    orderBy: { id: "asc" },
    select: {
      id: true,
      draft: { select: { configSnapshot: true } },
      publishedConfig: { select: { configSnapshot: true } },
    },
  });
  assert.equal(report.results.length, 2);
  assert.deepEqual(report.results.map(({ productId, source, classification }) => ({ productId, source, classification })), [
    { productId: "product-1", source: "draft", classification: "A" },
    { productId: "product-1", source: "published", classification: "E" },
  ]);
  assert.equal(JSON.stringify(report).includes("configSnapshot"), false);
});
