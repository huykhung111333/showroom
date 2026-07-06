import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { matchesProductQuery, matchesShowroomQuery, matchesSpaceType } from "../src/public/catalogFilters.js";

describe("matchesProductQuery", () => {
  const product = { name: "Modern Chair", description: "A sleek office chair." };

  it("matches everything when the query is empty", () => {
    assert.equal(matchesProductQuery(product, ""), true);
    assert.equal(matchesProductQuery(product, undefined), true);
    assert.equal(matchesProductQuery(product, "   "), true);
  });

  it("matches case-insensitively on name", () => {
    assert.equal(matchesProductQuery(product, "modern"), true);
    assert.equal(matchesProductQuery(product, "MODERN"), true);
  });

  it("matches on description when the name does not match", () => {
    assert.equal(matchesProductQuery(product, "office"), true);
  });

  it("does not match unrelated text", () => {
    assert.equal(matchesProductQuery(product, "sofa"), false);
  });

  it("does not throw on a product with a missing description", () => {
    assert.equal(matchesProductQuery({ name: "Table" }, "table"), true);
    assert.equal(matchesProductQuery({ name: "Table" }, "chair"), false);
  });
});

describe("matchesShowroomQuery", () => {
  const showroom = { name: "Studio Loft", description: "An open infinite studio." };

  it("matches everything when the query is empty", () => {
    assert.equal(matchesShowroomQuery(showroom, ""), true);
  });

  it("matches case-insensitively on name or description", () => {
    assert.equal(matchesShowroomQuery(showroom, "loft"), true);
    assert.equal(matchesShowroomQuery(showroom, "INFINITE"), true);
  });

  it("does not match unrelated text", () => {
    assert.equal(matchesShowroomQuery(showroom, "bounded"), false);
  });
});

describe("matchesSpaceType", () => {
  it("matches everything when no spaceType filter is given", () => {
    assert.equal(matchesSpaceType({ spaceType: "INFINITE_STUDIO" }, ""), true);
    assert.equal(matchesSpaceType({ spaceType: "INFINITE_STUDIO" }, null), true);
  });

  it("matches only the given spaceType", () => {
    assert.equal(matchesSpaceType({ spaceType: "BOUNDED_ROOM" }, "BOUNDED_ROOM"), true);
    assert.equal(matchesSpaceType({ spaceType: "BOUNDED_ROOM" }, "TEMPLATE"), false);
  });
});
