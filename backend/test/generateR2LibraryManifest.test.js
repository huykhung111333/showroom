import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import { parseArgs } from "../scripts/generateR2LibraryManifest.js";

const repositoryRoot = path.resolve(import.meta.dirname, "../..");
const output = path.resolve(repositoryRoot, "..", "r2-library-manifest.json");

test("R2 library manifest CLI requires explicit production read acknowledgement and external evidence path", () => {
  assert.throws(
    () => parseArgs(["--environment", "production", "--output", output], { repositoryRoot }),
    /allow-production-read/i,
  );
  assert.throws(
    () => parseArgs([
      "--environment", "production",
      "--allow-production-read",
      "--output", path.join(repositoryRoot, "evidence.json"),
    ], { repositoryRoot }),
    /outside the repository/i,
  );
  assert.deepEqual(
    parseArgs([
      "--environment", "production",
      "--allow-production-read",
      "--output", output,
    ], { repositoryRoot }),
    { environment: "production", outputPath: output },
  );
});
