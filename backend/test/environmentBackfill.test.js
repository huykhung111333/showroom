import assert from "node:assert/strict";
import { test } from "node:test";
import {
  environmentIdForKey,
  environmentNameFromId,
} from "../src/lib/environmentCatalog.js";

test("environment backfill derives human-readable names from environment ids", () => {
  assert.equal(environmentNameFromId("studio-small-09-2k"), "Studio Small 09 2k");
  assert.equal(environmentNameFromId("old-hall-2k"), "Old Hall 2k");
});

test("environment catalog derives canonical ids from HDR keys", () => {
  assert.equal(environmentIdForKey("environments/studio_small_09_2k.hdr"), "studio-small-09-2k");
  assert.equal(environmentIdForKey("environments/dusk/hdr/env-1k.hdr"), "dusk");
  assert.equal(environmentIdForKey("hdr/studio.hdr"), null);
});
