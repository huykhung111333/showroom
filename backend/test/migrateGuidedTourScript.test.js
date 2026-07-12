import assert from "node:assert/strict";
import test from "node:test";

import { parseMigrationArgs } from "../scripts/migrateGuidedTourToHotspots.js";

test("migration CLI defaults to preview and requires explicit environment and product", () => {
  assert.throws(() => parseMigrationArgs(["--product", "p-1"]), /environment/);
  assert.throws(() => parseMigrationArgs(["--environment", "local"]), /product/);
  const options = parseMigrationArgs(["--environment", "local", "--product", "p-1"]);
  assert.equal(options.apply, false);
  assert.equal(options.productId, "p-1");
});

test("apply requires exact product confirmation", () => {
  assert.throws(
    () => parseMigrationArgs(["--environment", "local", "--product", "p-1", "--apply"]),
    /confirm-product/,
  );
  assert.throws(
    () => parseMigrationArgs(["--environment", "local", "--product", "p-1", "--apply", "--confirm-product", "p-2"]),
    /exactly match/,
  );
});

test("remote and production apply require layered acknowledgements", () => {
  const base = ["--environment", "production", "--product", "p-1", "--apply", "--confirm-product", "p-1"];
  assert.throws(() => parseMigrationArgs(base), /allow-remote-apply/);
  assert.throws(() => parseMigrationArgs([...base, "--allow-remote-apply"]), /allow-production-write/);
  assert.equal(
    parseMigrationArgs([...base, "--allow-remote-apply", "--allow-production-write"]).apply,
    true,
  );
});
