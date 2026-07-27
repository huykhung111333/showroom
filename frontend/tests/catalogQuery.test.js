import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCatalogApiQuery,
  mergeCatalogItems,
  readCatalogState,
  updateCatalogParams,
} from "../src/public/catalogQuery.js";

test("catalog state uses safe URL defaults", () => {
  assert.deepEqual(readCatalogState(new URLSearchParams("sort=bad&view=bad&page=-1")), { q: "", sort: "newest", view: "grid", page: 1 });
});

test("catalog updates preserve view and reset pagination", () => {
  const next = updateCatalogParams(new URLSearchParams("view=list&page=3&sort=name-asc"), { q: "chair" });
  assert.equal(next.toString(), "view=list&sort=name-asc&q=chair");
});

test("catalog search preserves terms that happen to equal sort or view defaults", () => {
  for (const q of ["grid", "newest"]) {
    const next = updateCatalogParams(new URLSearchParams("page=3"), { q });
    assert.equal(next.get("q"), q);
    assert.equal(next.has("page"), false);
  }
});

test("catalog API batches use stable offsets and filters when no cursor is available", () => {
  const query = buildCatalogApiQuery({ q: "chair", sort: "name-desc", type: "BOUNDED_ROOM" }, { offsetIndex: 2 });
  assert.equal(query.toString(), "limit=12&offset=24&q=chair&sort=name-desc&type=BOUNDED_ROOM");
});

test("catalog API batches use a cursor instead of an offset once one is available", () => {
  const query = buildCatalogApiQuery({ q: "chair", sort: "name-desc" }, { cursor: "opaque-token" });
  assert.equal(query.toString(), "limit=12&cursor=opaque-token&q=chair&sort=name-desc");
});

test("catalog API batches default to offset 0 with no arguments", () => {
  const query = buildCatalogApiQuery({ q: "", sort: "newest" });
  assert.equal(query.toString(), "limit=12&offset=0");
});

test("catalog page merges preserve order without rendering duplicate identities", () => {
  const first = [{ id: "chair", name: "Chair" }, { id: "lamp", name: "Lamp" }];
  const second = [{ id: "chair", name: "Chair duplicate" }, { id: "desk", name: "Desk" }];

  assert.deepEqual(mergeCatalogItems(first, second), [
    { id: "chair", name: "Chair" },
    { id: "lamp", name: "Lamp" },
    { id: "desk", name: "Desk" },
  ]);
});
