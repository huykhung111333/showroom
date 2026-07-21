import assert from "node:assert/strict";
import test from "node:test";
import { parseAssetAvailabilityAuditArgs } from "../src/lib/assetAvailabilityAuditArgs.js";

test("availability audit defaults to bounded report mode", () => {
  assert.deepEqual(parseAssetAvailabilityAuditArgs([]), { apply: false, after: null, limit: 100, kind: null, status: null });
});

test("availability audit parses cursor and allowlisted filters", () => {
  assert.deepEqual(parseAssetAvailabilityAuditArgs(["--limit=25", "--after=abc", "--kind=MODEL", "--status=READY"]), {
    apply: false, after: "abc", limit: 25, kind: "MODEL", status: "READY",
  });
});

test("availability audit requires explicit confirmation for apply and rejects invalid filters", () => {
  assert.throws(() => parseAssetAvailabilityAuditArgs(["--apply"]), /confirm-apply/);
  assert.equal(parseAssetAvailabilityAuditArgs(["--apply", "--confirm-apply"]).apply, true);
  assert.throws(() => parseAssetAvailabilityAuditArgs(["--kind=VIDEO"]));
  assert.throws(() => parseAssetAvailabilityAuditArgs(["--status=FAILED"]));
});
