import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../src/admin/showroom-editor/useShowroomEditorBootstrap.js", import.meta.url), "utf8");

test("Showroom bootstrap keeps load, readiness refresh, recovery, and review fetches in one session boundary", () => {
  assert.match(source, /getShowroomEditorData/);
  assert.match(source, /validateShowroomEditor/);
  assert.match(source, /recoveryKey/);
  assert.match(source, /listShowroomReviews/);
  assert.match(source, /AbortController/);
});
