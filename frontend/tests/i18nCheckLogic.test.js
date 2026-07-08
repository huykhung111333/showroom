import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  flatten,
  stripPluralSuffix,
  coveredByCounterpart,
  findEmptyValues,
  findKeyEqualsValue,
} from "../scripts/i18nCheckLogic.js";

describe("flatten", () => {
  it("flattens nested objects into dot-path keys", () => {
    assert.deepEqual(flatten({ catalog: { searchPlaceholder: "Search" }, home: "Home" }), {
      "catalog.searchPlaceholder": "Search",
      home: "Home",
    });
  });

  it("returns an empty object for an empty object", () => {
    assert.deepEqual(flatten({}), {});
  });
});

describe("stripPluralSuffix", () => {
  it("strips a recognized plural suffix", () => {
    assert.equal(stripPluralSuffix("products_one"), "products");
    assert.equal(stripPluralSuffix("products_other"), "products");
  });

  it("returns null for a key with no plural suffix", () => {
    assert.equal(stripPluralSuffix("products"), null);
    assert.equal(stripPluralSuffix("catalog.searchPlaceholder"), null);
  });
});

describe("coveredByCounterpart — plural-equivalence default rule", () => {
  it("treats a Vietnamese base key as covering an English plural group", () => {
    // en: products_one, products_other ; vi: products (no suffix)
    const viKeys = ["products"];
    const viKeySet = new Set(viKeys);
    assert.equal(coveredByCounterpart("products_one", viKeySet, viKeys), true);
    assert.equal(coveredByCounterpart("products_other", viKeySet, viKeys), true);
  });

  it("treats matching Vietnamese plural suffixes as covering the English plural group", () => {
    const viKeys = ["products_one", "products_other"];
    const viKeySet = new Set(viKeys);
    assert.equal(coveredByCounterpart("products_one", viKeySet, viKeys), true);
    assert.equal(coveredByCounterpart("products_other", viKeySet, viKeys), true);
  });

  it("does not consider an English plural group covered when Vietnamese has neither the base nor the suffixed forms", () => {
    const viKeys = ["somethingElse"];
    const viKeySet = new Set(viKeys);
    assert.equal(coveredByCounterpart("products_one", viKeySet, viKeys), false);
  });

  it("treats an English base key as covered when Vietnamese defines the same base key", () => {
    const viKeys = ["catalog.searchPlaceholder"];
    const viKeySet = new Set(viKeys);
    assert.equal(coveredByCounterpart("catalog.searchPlaceholder", viKeySet, viKeys), true);
  });

  it("does not match unrelated keys", () => {
    const viKeys = ["catalog.searchPlaceholder"];
    const viKeySet = new Set(viKeys);
    assert.equal(coveredByCounterpart("catalog.clear", viKeySet, viKeys), false);
  });
});

describe("findEmptyValues", () => {
  it("finds keys whose string value is empty or whitespace-only", () => {
    assert.deepEqual(
      findEmptyValues({ a: "hello", b: "", c: "   " }),
      ["b", "c"],
    );
  });

  it("returns an empty array when nothing is empty", () => {
    assert.deepEqual(findEmptyValues({ a: "hello" }), []);
  });
});

describe("findKeyEqualsValue", () => {
  it("finds keys whose value is identical to the key path itself", () => {
    assert.deepEqual(
      findKeyEqualsValue({ "catalog.clear": "catalog.clear", "catalog.search": "Search" }),
      ["catalog.clear"],
    );
  });
});
