import assert from "node:assert/strict";
import test from "node:test";

import { parseQueueReportArgs, runPreviewQueueReport } from "../scripts/reportPreviewQueue.js";

test("parseQueueReportArgs requires an explicit environment", () => {
  assert.throws(() => parseQueueReportArgs([]), /Pass --environment/);
  assert.deepEqual(parseQueueReportArgs(["--environment", "local"]), { environment: "local", allowProductionRead: false });
});

test("parseQueueReportArgs requires --allow-production-read for production", () => {
  assert.throws(() => parseQueueReportArgs(["--environment", "production"]), /requires --allow-production-read/);
});

test("runPreviewQueueReport reports queue depth, processing count, and oldest-pending age", async () => {
  const now = new Date("2026-07-26T12:00:00Z");
  const fakePrisma = {
    assetPreviewJob: {
      count: async ({ where }) => {
        if (where.status === "PENDING") return 3;
        if (where.status === "PROCESSING") return 1;
        if (where.status === "FAILED") return 2;
        return 0;
      },
      findFirst: async () => ({ id: "job-oldest", requestedAt: new Date("2026-07-26T11:45:00Z") }),
    },
  };

  const report = await runPreviewQueueReport(fakePrisma, now);
  assert.equal(report.queueDepth, 3);
  assert.equal(report.processingCount, 1);
  assert.equal(report.oldestPendingJobId, "job-oldest");
  assert.equal(report.oldestPendingJobAgeMs, 15 * 60_000);
  assert.equal(report.failedLastHour, 2);
});

test("runPreviewQueueReport reports zero age when the queue is empty", async () => {
  const fakePrisma = {
    assetPreviewJob: {
      count: async () => 0,
      findFirst: async () => null,
    },
  };

  const report = await runPreviewQueueReport(fakePrisma, new Date());
  assert.equal(report.queueDepth, 0);
  assert.equal(report.oldestPendingJobId, null);
  assert.equal(report.oldestPendingJobAgeMs, 0);
});

test("runPreviewQueueReport includes fenced Showroom preview metrics when available", async () => {
  const jobModel = {
    count: async ({ where }) => where.status === "PENDING" ? 2 : where.status === "PROCESSING" ? 1 : 3,
    findFirst: async () => ({ id: "showroom-job", requestedAt: new Date("2026-07-26T11:55:00Z") }),
  };
  const report = await runPreviewQueueReport({ assetPreviewJob: jobModel, showroomPreviewJob: jobModel }, new Date("2026-07-26T12:00:00Z"));
  assert.deepEqual(report.showroom, {
    queueDepth: 2,
    processingCount: 1,
    oldestPendingJobId: "showroom-job",
    oldestPendingJobAgeMs: 5 * 60_000,
    failedLastHour: 3,
  });
});
