import assert from "node:assert/strict";
import test from "node:test";

import { parseReportArgs, runTourRuntimeModeReport } from "../scripts/reportTourRuntimeModeCounts.js";

test("parseReportArgs requires an explicit environment", () => {
  assert.throws(() => parseReportArgs([]), /Pass --environment/);
  assert.deepEqual(parseReportArgs(["--environment", "local"]), { environment: "local", allowProductionRead: false });
  assert.deepEqual(parseReportArgs(["--environment=staging"]), { environment: "staging", allowProductionRead: false });
});

test("parseReportArgs requires --allow-production-read for production", () => {
  assert.throws(() => parseReportArgs(["--environment", "production"]), /requires --allow-production-read/);
  assert.deepEqual(parseReportArgs(["--environment", "production", "--allow-production-read"]), {
    environment: "production",
    allowProductionRead: true,
  });
});

test("runTourRuntimeModeReport aggregates totals by mode and flags any observed legacy usage", async () => {
  const fakePrisma = {
    tourRuntimeModeCount: {
      groupBy: async () => [
        { mode: "new", _sum: { count: 10 } },
        { mode: "legacy-adapter", _sum: { count: 2 } },
      ],
    },
    product: {
      findMany: async () => [
        { id: "p-1", name: "Chair", tourRuntimeModeCounts: [{ mode: "new", count: 8 }, { mode: "legacy-adapter", count: 2 }] },
        { id: "p-2", name: "Table", tourRuntimeModeCounts: [{ mode: "new", count: 2 }] },
      ],
    },
  };

  const report = await runTourRuntimeModeReport(fakePrisma);
  assert.deepEqual(report.totals, { new: 10, "legacy-adapter": 2, legacy: 0 });
  assert.equal(report.observedLegacyUsage, true);
  assert.deepEqual(report.products, [
    { productId: "p-1", name: "Chair", counts: { new: 8, "legacy-adapter": 2 } },
    { productId: "p-2", name: "Table", counts: { new: 2 } },
  ]);
});

test("runTourRuntimeModeReport reports zero legacy usage when only the new path was ever recorded", async () => {
  const fakePrisma = {
    tourRuntimeModeCount: { groupBy: async () => [{ mode: "new", _sum: { count: 5 } }] },
    product: { findMany: async () => [] },
  };

  const report = await runTourRuntimeModeReport(fakePrisma);
  assert.deepEqual(report.totals, { new: 5, "legacy-adapter": 0, legacy: 0 });
  assert.equal(report.observedLegacyUsage, false);
  assert.deepEqual(report.products, []);
});
