import assert from "node:assert/strict";
import test from "node:test";

import {
  evaluatePreviewV2Canary,
  parsePreviewV2CanaryArgs,
} from "../scripts/verifyPreviewV2Canary.js";

test("Preview V2 canary verifier requires an explicit target and production-read acknowledgement", () => {
  assert.throws(() => parsePreviewV2CanaryArgs([]), /environment/i);
  assert.throws(
    () => parsePreviewV2CanaryArgs(["--environment=production"]),
    /allow-production-read/i,
  );
  assert.deepEqual(
    parsePreviewV2CanaryArgs(["--environment", "staging", "--max-age-seconds=30"]),
    { environment: "staging", maxAgeMs: 30_000 },
  );
});

test("Preview V2 canary verifier reports only the actionable readiness facts", () => {
  assert.deepEqual(
    evaluatePreviewV2Canary({
      health: { status: "HEALTHY", ageMs: 1_000 },
      queueInstalled: true,
      audit: { audited: 3, findings: [] },
    }),
    { ready: true, failures: [], audited: 3, findings: 0, heartbeatAgeMs: 1_000 },
  );
  assert.deepEqual(
    evaluatePreviewV2Canary({
      health: { status: "STALE", ageMs: 60_000 },
      queueInstalled: false,
      audit: { audited: 3, findings: [{ code: "OBJECT_UNAVAILABLE" }] },
    }),
    {
      ready: false,
      failures: ["PG_BOSS_QUEUE_UNAVAILABLE", "ASSET_V2_HEARTBEAT_STALE", "PREVIEW_AUDIT_FINDINGS"],
      audited: 3,
      findings: 1,
      heartbeatAgeMs: 60_000,
    },
  );
});
