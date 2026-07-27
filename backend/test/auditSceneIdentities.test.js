import assert from "node:assert/strict";
import test from "node:test";

import {
  auditSceneIdentitySnapshot,
  parseSceneIdentityAuditArgs,
  runSceneIdentityAudit,
} from "../scripts/auditSceneIdentities.js";

test("scene identity audit requires an explicit environment and production opt-in", () => {
  assert.throws(() => parseSceneIdentityAuditArgs([]), /--environment/);
  assert.throws(() => parseSceneIdentityAuditArgs(["--environment", "production"]), /--allow-production-read/);
  assert.deepEqual(parseSceneIdentityAuditArgs(["--environment=local"]), {
    environment: "local",
    allowProductionRead: false,
  });
  assert.deepEqual(
    parseSceneIdentityAuditArgs(["--environment", "production", "--allow-production-read"]),
    { environment: "production", allowProductionRead: true },
  );
});

test("snapshot audit covers product and showroom sibling collections", () => {
  const productIssues = auditSceneIdentitySnapshot("product", {
    hotspots: [{ localId: "same" }, { localId: "same" }],
    colors: [{}],
  });
  assert.deepEqual(productIssues.map((issue) => issue.code), [
    "HOTSPOT_DUPLICATE_ID",
    "COLOR_MISSING_ID",
  ]);

  const showroomIssues = auditSceneIdentitySnapshot("showroom", {
    placements: [{ localId: "same" }, { id: "same" }],
    lightingConfig: { ceilingLights: [{}] },
  });
  assert.deepEqual(showroomIssues.map((issue) => issue.code), [
    "PLACEMENT_DUPLICATE_ID",
    "CEILING_LIGHT_MISSING_ID",
  ]);
});

test("database audit is read-only and excludes raw snapshots and scene IDs", async () => {
  const calls = [];
  const query = async (targetType) => {
    calls.push(targetType);
    return [{
      id: `${targetType}-1`,
      draft: { configSnapshot: { placements: [{ id: "private-scene-id" }] } },
      publishedConfig: null,
    }];
  };
  const prisma = {
    product: { findMany: async () => query("product") },
    showroom: { findMany: async () => query("showroom") },
  };

  const report = await runSceneIdentityAudit(prisma);

  assert.deepEqual(calls.sort(), ["product", "showroom"]);
  assert.deepEqual(report.summary, {
    resourceCount: 2,
    snapshotCount: 2,
    affectedSnapshotCount: 0,
    issueCount: 0,
  });
  assert.equal(JSON.stringify(report).includes("configSnapshot"), false);
  assert.equal(JSON.stringify(report).includes("private-scene-id"), false);
});
