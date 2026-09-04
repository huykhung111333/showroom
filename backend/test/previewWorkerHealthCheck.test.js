import assert from "node:assert/strict";
import test from "node:test";
import { parsePreviewWorkerHealthCheckOptions } from "../scripts/previewWorkerHealthCheck.js";

test("preview worker health check requires an allowlisted worker and bounded age", () => {
  assert.deepEqual(
    parsePreviewWorkerHealthCheckOptions(["--worker=ASSET_V2", "--max-age-seconds=45"]),
    { workerKind: "ASSET_V2", maxAgeMs: 45_000 },
  );
  assert.throws(() => parsePreviewWorkerHealthCheckOptions(["--worker=V1"]), /worker/i);
  assert.throws(() => parsePreviewWorkerHealthCheckOptions(["--worker=ASSET_V2", "--max-age-seconds=0"]), /max age/i);
});
