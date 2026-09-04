import assert from "node:assert/strict";
import test from "node:test";
import { parsePreviewCleanupOptions } from "../scripts/previewCleanup.js";

test("preview cleanup defaults to a dry run", () => {
  assert.deepEqual(parsePreviewCleanupOptions([]), { dryRun: true });
});

test("preview cleanup requires explicit confirmation for destructive apply", () => {
  assert.throws(
    () => parsePreviewCleanupOptions(["--execute"]),
    /--confirm/,
  );
  assert.deepEqual(parsePreviewCleanupOptions(["--execute", "--confirm"]), { dryRun: false });
});
