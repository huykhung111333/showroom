import assert from "node:assert/strict";
import test from "node:test";
import {
  encodeCursorForSort,
  parseProductCatalogQuery,
  parseShowroomCatalogQuery,
} from "../src/lib/publicCatalogQuery.js";

test("product catalog query builds published search, sorting, and pagination", () => {
  const result = parseProductCatalogQuery({ q: " chair ", sort: "name-desc", limit: "12", offset: "24" });
  assert.deepEqual(result, {
    limit: 12,
    offset: 24,
    cursor: null,
    sort: "name-desc",
    where: {
      status: "PUBLISHED",
      OR: [
        { name: { contains: "chair", mode: "insensitive" } },
        { description: { contains: "chair", mode: "insensitive" } },
      ],
    },
    countWhere: result.where,
    orderBy: [{ name: "desc" }, { id: "asc" }],
  });
});

test("showroom catalog query supports space type and placement sorting", () => {
  const result = parseShowroomCatalogQuery({ type: "BOUNDED_ROOM", sort: "placements-desc" });
  assert.deepEqual(result, {
    limit: 50,
    offset: 0,
    cursor: null,
    sort: "placements-desc",
    where: { AND: [{ status: "PUBLISHED" }, { spaceType: "BOUNDED_ROOM" }] },
    countWhere: result.where,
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

test("catalog query bounds offset to a hard ceiling", () => {
  assert.equal(parseProductCatalogQuery({ offset: "999999" }).offset, 2000);
});

test("cursor round-trips through encode/decode and produces a keyset WHERE that excludes the count query", () => {
  const publishedAt = new Date("2026-01-05T00:00:00.000Z");
  const cursorToken = encodeCursorForSort("newest", { id: "prod_123", publishedAt });
  const result = parseProductCatalogQuery({ cursor: cursorToken });

  assert.equal(result.cursor, cursorToken);
  assert.deepEqual(result.where, {
    AND: [
      { status: "PUBLISHED" },
      {
        OR: [
          { publishedAt: { lt: publishedAt } },
          { publishedAt, id: { gt: "prod_123" } },
        ],
      },
    ],
  });
  // The count must reflect the full filtered set, not "remaining from here" —
  // it must not carry the keyset condition.
  assert.deepEqual(result.countWhere, { status: "PUBLISHED" });
});

test("cursor pagination is rejected for a sort with no keyset support", () => {
  const cursorToken = encodeCursorForSort("newest", { id: "sr_1", publishedAt: new Date() });
  assert.throws(
    () => parseShowroomCatalogQuery({ sort: "placements-desc", cursor: cursorToken }),
    (error) => error.status === 400,
  );
});

test("cursor and offset cannot be combined", () => {
  const cursorToken = encodeCursorForSort("newest", { id: "prod_1", publishedAt: new Date() });
  assert.throws(
    () => parseProductCatalogQuery({ cursor: cursorToken, offset: "10" }),
    (error) => error.status === 400,
  );
});

test("a malformed, tampered, or cross-sort cursor is rejected generically", () => {
  const nameCursor = encodeCursorForSort("name-asc", { id: "prod_1", name: "Chair" });
  for (const badCursor of ["not-valid-base64!!!", "e30", nameCursor]) {
    assert.throws(
      () => parseProductCatalogQuery({ cursor: badCursor, sort: "newest" }),
      (error) => error.status === 400,
    );
  }
});

test("encodeCursorForSort returns null for a sort with no keyset support", () => {
  assert.equal(encodeCursorForSort("placements-desc", { id: "sr_1" }), null);
});
