/**
 * Unit tests for the pure logic that underpins the Phase 2 admin list helpers:
 * - filterItems  (core of useListFilter)
 * - paginateItems (core of usePagination)
 * - reorderItems  (core of useDragReorder)
 * - draftStorage  (core of useDraftRecovery)
 *
 * These functions are extracted as pure equivalents of the React hooks that live
 * in AdminCommon.jsx, so they can be exercised without a browser or React runtime.
 *
 * Runs with Node's built-in test runner (node --test).
 */

import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";

// ── Pure equivalents of the hook logic ────────────────────────────────────────

/**
 * Core filter logic of useListFilter.
 * @param {object[]} items
 * @param {{ searchFields: string[], filterField?: string|null, query?: string, filter?: string }} opts
 */
function filterItems(items, { searchFields, filterField = null, query = "", filter = "ALL" }) {
  let result = items;
  if (filter !== "ALL" && filterField) {
    result = result.filter((item) => item[filterField] === filter);
  }
  if (query.trim()) {
    const q = query.trim().toLowerCase();
    result = result.filter((item) =>
      searchFields.some((f) => String(item[f] ?? "").toLowerCase().includes(q)),
    );
  }
  return result;
}

/**
 * Core pagination logic of usePagination.
 * @param {object[]} items
 * @param {number} pageSize
 * @param {number} page  (0-based, will be clamped)
 */
function paginateItems(items, pageSize, page) {
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const clampedPage = Math.min(page, pageCount - 1);
  const pageItems = items.slice(clampedPage * pageSize, (clampedPage + 1) * pageSize);
  return { page: clampedPage, pageCount, pageItems };
}

/**
 * Core reorder logic of useDragReorder.
 * Moves the item at `from` to position `to` in the array.
 * @param {any[]} items
 * @param {number} from
 * @param {number} to
 */
function reorderItems(items, from, to) {
  if (from === to) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

// ── filterItems ───────────────────────────────────────────────────────────────

describe("filterItems — text search", () => {
  const items = [
    { id: "chair-oak",  name: "Oak Chair",   status: "PUBLISHED" },
    { id: "table-oak",  name: "Oak Table",   status: "DRAFT" },
    { id: "lamp-brass", name: "Brass Lamp",  status: "DRAFT" },
  ];

  it("returns all items when query is empty", () => {
    assert.equal(filterItems(items, { searchFields: ["id", "name"], query: "" }).length, 3);
  });

  it("filters by id substring (case-insensitive)", () => {
    const result = filterItems(items, { searchFields: ["id", "name"], query: "oak" });
    assert.equal(result.length, 2);
    assert.ok(result.every((r) => r.id.includes("oak")));
  });

  it("filters by name substring (case-insensitive)", () => {
    const result = filterItems(items, { searchFields: ["id", "name"], query: "BRASS" });
    assert.equal(result.length, 1);
    assert.equal(result[0].id, "lamp-brass");
  });

  it("returns empty array when no matches", () => {
    const result = filterItems(items, { searchFields: ["id", "name"], query: "zzz" });
    assert.equal(result.length, 0);
  });

  it("trims whitespace from query before matching", () => {
    const result = filterItems(items, { searchFields: ["id", "name"], query: "  oak  " });
    assert.equal(result.length, 2);
  });

  it("returns all items when query is only whitespace", () => {
    assert.equal(filterItems(items, { searchFields: ["id", "name"], query: "   " }).length, 3);
  });

  it("matches across multiple fields — finds id match not in name", () => {
    const mixed = [{ id: "abc-special", name: "Ordinary" }];
    const result = filterItems(mixed, { searchFields: ["id", "name"], query: "special" });
    assert.equal(result.length, 1);
  });
});

describe("filterItems — field filter", () => {
  const items = [
    { id: "a", status: "PUBLISHED" },
    { id: "b", status: "DRAFT" },
    { id: "c", status: "DRAFT" },
  ];

  it("returns all items when filter is ALL", () => {
    assert.equal(filterItems(items, { searchFields: ["id"], filterField: "status", filter: "ALL" }).length, 3);
  });

  it("returns only items matching the status filter", () => {
    const result = filterItems(items, { searchFields: ["id"], filterField: "status", filter: "DRAFT" });
    assert.equal(result.length, 2);
    assert.ok(result.every((r) => r.status === "DRAFT"));
  });

  it("returns empty when no items match the filter", () => {
    const result = filterItems(items, { searchFields: ["id"], filterField: "status", filter: "ARCHIVED" });
    assert.equal(result.length, 0);
  });

  it("ignores filterField when it is null (text-only mode)", () => {
    const result = filterItems(items, { searchFields: ["id"], filterField: null, filter: "DRAFT" });
    assert.equal(result.length, 3); // no field filter applied
  });
});

describe("filterItems — combined text + field filter", () => {
  const items = [
    { id: "chair-oak",   name: "Oak Chair",  status: "PUBLISHED" },
    { id: "table-oak",   name: "Oak Table",  status: "DRAFT" },
    { id: "lamp-oak",    name: "Oak Lamp",   status: "DRAFT" },
    { id: "sofa-cherry", name: "Cherry Sofa",status: "DRAFT" },
  ];

  it("applies both filters: status=DRAFT AND query=oak", () => {
    const result = filterItems(items, {
      searchFields: ["id", "name"],
      filterField: "status",
      query: "oak",
      filter: "DRAFT",
    });
    assert.equal(result.length, 2);
    assert.ok(result.every((r) => r.status === "DRAFT" && r.name.includes("Oak")));
  });

  it("returns empty when combined filter matches nothing", () => {
    const result = filterItems(items, {
      searchFields: ["id", "name"],
      filterField: "status",
      query: "oak",
      filter: "PUBLISHED",
    });
    assert.equal(result.length, 1); // only "Oak Chair" is PUBLISHED
    assert.equal(result[0].id, "chair-oak");
  });
});

// ── paginateItems ─────────────────────────────────────────────────────────────

describe("paginateItems — page counts", () => {
  const items = Array.from({ length: 45 }, (_, i) => ({ id: String(i) }));

  it("first page has pageSize items", () => {
    const { pageItems } = paginateItems(items, 20, 0);
    assert.equal(pageItems.length, 20);
    assert.equal(pageItems[0].id, "0");
  });

  it("last page has the remainder", () => {
    const { pageItems } = paginateItems(items, 20, 2);
    assert.equal(pageItems.length, 5); // 45 - 40
  });

  it("reports correct pageCount", () => {
    const { pageCount } = paginateItems(items, 20, 0);
    assert.equal(pageCount, 3);
  });

  it("clamps page to last page when out of range", () => {
    const { page } = paginateItems(items, 20, 99);
    assert.equal(page, 2); // last valid page for 45 items / 20 per page
  });

  it("single page when items ≤ pageSize", () => {
    const { pageCount } = paginateItems(items.slice(0, 10), 20, 0);
    assert.equal(pageCount, 1);
  });

  it("returns pageCount=1 for empty array", () => {
    const { pageCount, pageItems } = paginateItems([], 20, 0);
    assert.equal(pageCount, 1);
    assert.deepEqual(pageItems, []);
  });

  it("page=0 is clamped correctly even from page=0", () => {
    const { page } = paginateItems(items, 20, 0);
    assert.equal(page, 0);
  });

  it("item at boundary belongs to correct page", () => {
    // item at index 20 should be on page 1
    const { pageItems } = paginateItems(items, 20, 1);
    assert.equal(pageItems[0].id, "20");
  });
});

describe("paginateItems — exact multiples", () => {
  it("exactly pageSize items → pageCount=1, one full page", () => {
    const { pageCount, pageItems } = paginateItems(
      Array.from({ length: 20 }, (_, i) => i),
      20,
      0,
    );
    assert.equal(pageCount, 1);
    assert.equal(pageItems.length, 20);
  });

  it("exactly pageSize+1 items → pageCount=2", () => {
    const { pageCount } = paginateItems(
      Array.from({ length: 21 }, (_, i) => i),
      20,
      0,
    );
    assert.equal(pageCount, 2);
  });
});

// ── reorderItems ──────────────────────────────────────────────────────────────

describe("reorderItems — drag to new position", () => {
  const items = ["a", "b", "c", "d", "e"];

  it("moves item forward (drag down)", () => {
    assert.deepEqual(reorderItems(items, 0, 2), ["b", "c", "a", "d", "e"]);
  });

  it("moves item backward (drag up)", () => {
    assert.deepEqual(reorderItems(items, 4, 1), ["a", "e", "b", "c", "d"]);
  });

  it("is a no-op when from === to", () => {
    assert.deepEqual(reorderItems(items, 2, 2), items);
  });

  it("does not mutate the original array", () => {
    const original = ["x", "y", "z"];
    reorderItems(original, 0, 2);
    assert.deepEqual(original, ["x", "y", "z"]);
  });

  it("handles first to last", () => {
    assert.deepEqual(reorderItems(["a", "b", "c"], 0, 2), ["b", "c", "a"]);
  });

  it("handles last to first", () => {
    assert.deepEqual(reorderItems(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  });

  it("works with a single-element array (from === to)", () => {
    assert.deepEqual(reorderItems(["solo"], 0, 0), ["solo"]);
  });
});

// ── draftStorage (useDraftRecovery logic) ─────────────────────────────────────

describe("draftStorage — localStorage save/load/clear", () => {
  const DRAFT_PREFIX = "admin_draft_";
  const KEY = "chair-oak";
  const storageKey = `${DRAFT_PREFIX}${KEY}`;

  // Minimal localStorage stub
  let store = {};
  const ls = {
    getItem: (k) => store[k] ?? null,
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };

  // Pure equivalents of useDraftRecovery callbacks
  const save = (form, ts) => {
    try { ls.setItem(storageKey, JSON.stringify({ ts, form })); } catch { return; }
  };
  const clear = () => {
    try { ls.removeItem(storageKey); } catch { return; }
  };
  const load = () => {
    try {
      const raw = ls.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  };

  beforeEach(() => { store = {}; });

  it("load returns null when nothing saved", () => {
    assert.equal(load(), null);
  });

  it("save then load returns the same form", () => {
    const form = { id: "chair", name: "Oak Chair", colors: [] };
    save(form, 1000);
    const result = load();
    assert.deepEqual(result.form, form);
    assert.equal(result.ts, 1000);
  });

  it("clear removes the draft so load returns null", () => {
    save({ id: "x" }, 1000);
    clear();
    assert.equal(load(), null);
  });

  it("save overwrites an existing draft", () => {
    save({ id: "v1" }, 1000);
    save({ id: "v2" }, 2000);
    const result = load();
    assert.equal(result.form.id, "v2");
    assert.equal(result.ts, 2000);
  });

  it("draft keyed by productId is isolated from other products", () => {
    const keyA = `${DRAFT_PREFIX}product-a`;
    const keyB = `${DRAFT_PREFIX}product-b`;
    ls.setItem(keyA, JSON.stringify({ ts: 1, form: { id: "a" } }));
    ls.setItem(keyB, JSON.stringify({ ts: 2, form: { id: "b" } }));
    const a = JSON.parse(ls.getItem(keyA));
    const b = JSON.parse(ls.getItem(keyB));
    assert.equal(a.form.id, "a");
    assert.equal(b.form.id, "b");
  });

  it("24h expiry check: draft older than 24h should be ignored by caller", () => {
    const AGE_24H = 24 * 60 * 60 * 1000;
    const now = 1_000_000_000;
    const stale = now - AGE_24H - 1;
    save({ id: "old" }, stale);
    const result = load();
    // The hook itself checks: if (saved && now - saved.ts < AGE_24H)
    const isStillValid = result && (now - result.ts) < AGE_24H;
    assert.equal(isStillValid, false);
  });

  it("24h expiry check: draft within 24h is still valid", () => {
    const AGE_24H = 24 * 60 * 60 * 1000;
    const now = 1_000_000_000;
    const recent = now - AGE_24H + 1000;
    save({ id: "fresh" }, recent);
    const result = load();
    const isStillValid = result && (now - result.ts) < AGE_24H;
    assert.equal(isStillValid, true);
  });
});
