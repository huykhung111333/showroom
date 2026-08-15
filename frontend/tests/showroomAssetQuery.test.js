import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { mergeShowroomAssetPages, showroomAssetPageHasMore } from "../src/admin/showroom-editor/showroomAssetQueryState.js";

test("asset pages retain stable unique rows when a later page overlaps an earlier request", () => {
  const merged = mergeShowroomAssetPages(
    [{ id: "a", key: "models/a.glb" }, { id: "b", key: "models/b-old.glb" }],
    [{ id: "b", key: "models/b.glb" }, { id: "c", key: "models/c.glb" }],
  );
  assert.deepEqual(merged, [
    { id: "a", key: "models/a.glb" },
    { id: "b", key: "models/b.glb" },
    { id: "c", key: "models/c.glb" },
  ]);
});

test("load-more remains available only while the server reports unseen rows", () => {
  assert.equal(showroomAssetPageHasMore({ items: Array.from({ length: 50 }), total: 51 }), true);
  assert.equal(showroomAssetPageHasMore({ items: Array.from({ length: 51 }), total: 51 }), false);
});

test("asset query issues separate server-authoritative MODEL and IMAGE requests with cancellation", () => {
  const source = fs.readFileSync(new URL("../src/admin/showroom-editor/useShowroomAssetQuery.js", import.meta.url), "utf8");
  assert.match(source, /const ASSET_KINDS = \["MODEL", "IMAGE"\]/);
  assert.match(source, /loadAdminAssetsPage\(adminApiKey/);
  assert.match(source, /kind,\s*status: "READY",\s*q: query\.trim\(\) \|\| undefined/s);
  assert.match(source, /controllersRef\.current\.get\(kind\)\?\.abort\(\)/);
  assert.match(source, /limit: PAGE_SIZE,\s*offset/s);
});
