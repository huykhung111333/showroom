import assert from "node:assert/strict";
import test from "node:test";
import { parseProductCatalogQuery, parseShowroomCatalogQuery } from "../src/lib/publicCatalogQuery.js";

test("product catalog query builds published search, sorting, and pagination", () => {
  assert.deepEqual(parseProductCatalogQuery({ q: " chair ", sort: "name-desc", limit: "12", offset: "24" }), {
    limit: 12,
    offset: 24,
    where: {
      status: "PUBLISHED",
      OR: [
        { name: { contains: "chair", mode: "insensitive" } },
        { description: { contains: "chair", mode: "insensitive" } },
      ],
    },
    orderBy: [{ name: "desc" }, { id: "asc" }],
  });
});

test("showroom catalog query supports space type and placement sorting", () => {
  assert.deepEqual(parseShowroomCatalogQuery({ type: "BOUNDED_ROOM", sort: "placements-desc" }), {
    limit: 50,
    offset: 0,
    where: { status: "PUBLISHED", spaceType: "BOUNDED_ROOM" },
    orderBy: [{ placements: { _count: "desc" } }, { id: "asc" }],
  });
});

test("catalog queries reject unknown params, sorts, and showroom types", () => {
  for (const query of [
    { unexpected: "value" },
    { sort: "popular" },
    { limit: "0" },
    { offset: "-1" },
  ]) {
    assert.throws(() => parseProductCatalogQuery(query), (error) => error.status === 400);
  }
  assert.throws(
    () => parseShowroomCatalogQuery({ type: "SECRET_ROOM" }),
    (error) => error.status === 400,
  );
});

test("catalog query uses stable newest ordering by default", () => {
  assert.deepEqual(parseProductCatalogQuery({}).orderBy, [{ publishedAt: "desc" }, { id: "asc" }]);
  assert.deepEqual(parseShowroomCatalogQuery({}).orderBy, [{ publishedAt: "desc" }, { id: "asc" }]);
});

test("catalog query preserves the shared 100 item limit cap", () => {
  assert.equal(parseProductCatalogQuery({ limit: "500" }).limit, 100);
});
