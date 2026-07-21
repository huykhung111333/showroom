import assert from "node:assert/strict";
import test from "node:test";
import { parseProductEnvironmentMigrationArgs } from "../src/lib/productEnvironmentMigrationArgs.js";

test("Product environment audit is read-only by default", () => {
  assert.deepEqual(parseProductEnvironmentMigrationArgs([]), {
    apply: false, includePublished: false, mappingPath: null,
  });
});

test("apply and published snapshot mutation require explicit flags", () => {
  assert.throws(() => parseProductEnvironmentMigrationArgs(["--apply"]), /confirm-apply/);
  assert.deepEqual(parseProductEnvironmentMigrationArgs([
    "--apply", "--confirm-apply", "--include-published", "--mapping=legacy.json",
  ]), { apply: true, includePublished: true, mappingPath: "legacy.json" });
});
