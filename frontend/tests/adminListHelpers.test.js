import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { applyListControls, filterItems, paginateItems } from "../src/admin/adminListControls.js";

function reorderItems(items, from, to) {
  if (from === to) return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

describe("filterItems - text search", () => {
  const items = [
    { id: "chair-oak", name: "Oak Chair", status: "PUBLISHED" },
    { id: "table-oak", name: "Oak Table", status: "DRAFT" },
    { id: "lamp-brass", name: "Brass Lamp", status: "DRAFT" },
  ];

  it("returns all items when query is empty", () => {
    assert.equal(filterItems(items, { searchFields: ["id", "name"], query: "" }).length, 3);
  });

  it("filters by id substring case-insensitively", () => {
    const result = filterItems(items, { searchFields: ["id", "name"], query: "oak" });
    assert.equal(result.length, 2);
    assert.ok(result.every((item) => item.id.includes("oak")));
  });

  it("filters by name substring case-insensitively", () => {
    const result = filterItems(items, { searchFields: ["id", "name"], query: "BRASS" });
    assert.equal(result.length, 1);
    assert.equal(result[0].id, "lamp-brass");
  });
});

describe("filterItems - field filter", () => {
  const items = [
    { id: "a", status: "PUBLISHED" },
    { id: "b", status: "DRAFT" },
    { id: "c", status: "DRAFT" },
  ];

  it("returns all items when filter is ALL", () => {
    assert.equal(filterItems(items, { searchFields: ["id"], filterField: "status", filter: "ALL" }).length, 3);
  });

  it("returns only items matching the field filter", () => {
    const result = filterItems(items, { searchFields: ["id"], filterField: "status", filter: "DRAFT" });
    assert.equal(result.length, 2);
    assert.ok(result.every((item) => item.status === "DRAFT"));
  });
});

describe("applyListControls - multi-column filters and sort", () => {
  const items = [
    {
      id: "a",
      _displayName: "Alpha",
      key: "public/images/alpha.png",
      kind: "IMAGE",
      status: "READY",
      mimeType: "image/png",
      sizeBytes: 240,
      lastValidatedAt: "2026-06-20T10:00:00.000Z",
      referencedBy: [],
      publicUrl: "https://assets.example/alpha.png",
    },
    {
      id: "b",
      _displayName: "Bravo",
      key: "models/bravo.glb",
      kind: "MODEL",
      status: "MISSING",
      mimeType: "model/gltf-binary",
      sizeBytes: null,
      lastValidatedAt: null,
      referencedBy: [{ type: "PRODUCT_MODEL", name: "Chair" }],
      publicUrl: "https://assets.example/bravo.glb",
    },
    {
      id: "c",
      _displayName: "Charlie",
      key: "environments/charlie.hdr",
      kind: "HDR",
      status: "READY",
      mimeType: "image/vnd.radiance",
      sizeBytes: 2_400_000,
      lastValidatedAt: "2026-06-19T10:00:00.000Z",
      referencedBy: [{ type: "ENVIRONMENT_HDR", name: "Studio" }],
      publicUrl: "https://assets.example/charlie.hdr",
    },
  ];

  const defs = {
    image: {
      filter(item, value) {
        const hasImage = item.kind === "IMAGE" ? Boolean(item.publicUrl) : Boolean(item.previewImage?.publicUrl);
        return value === "HAS_IMAGE" ? hasImage : !hasImage;
      },
      sortValue(item) {
        return item.kind === "IMAGE" ? (item.publicUrl ? 1 : 0) : (item.previewImage?.publicUrl ? 1 : 0);
      },
    },
    kind: {
      filter(item, value) {
        return item.kind === value;
      },
      sortValue(item) {
        return item.kind;
      },
    },
    referencedBy: {
      filter(item, value) {
        const count = item.referencedBy.length;
        return value === "REFERENCED" ? count > 0 : count === 0;
      },
      sortValue(item) {
        return item.referencedBy.length;
      },
    },
    size: {
      filter(item, value) {
        const size = Number(item.sizeBytes ?? 0);
        if (value === "LT_1MB") return size > 0 && size < 1_000_000;
        if (value === "GTE_1MB") return size >= 1_000_000;
        return true;
      },
      sortValue(item) {
        return Number(item.sizeBytes ?? -1);
      },
    },
    lastValidated: {
      filter(item, value) {
        return value === "VALIDATED" ? Boolean(item.lastValidatedAt) : !item.lastValidatedAt;
      },
      sortValue(item) {
        return item.lastValidatedAt ? new Date(item.lastValidatedAt).getTime() : -1;
      },
    },
    name: {
      filter(item, value) {
        return item._displayName.toLowerCase().includes(String(value).toLowerCase());
      },
      sortValue(item) {
        return item._displayName;
      },
    },
  };

  it("combines global search with column filters", () => {
    const result = applyListControls(items, {
      query: "a",
      searchFields: ["_displayName", "key", "mimeType"],
      filters: { kind: "IMAGE", referencedBy: "UNREFERENCED" },
      filterDefs: defs,
      sort: { key: null, direction: "asc" },
    });
    assert.deepEqual(result.map((item) => item.id), ["a"]);
  });

  it("sorts by validated date descending", () => {
    const result = applyListControls(items, {
      filters: {},
      filterDefs: defs,
      sort: { key: "lastValidated", direction: "desc" },
    });
    assert.deepEqual(result.map((item) => item.id), ["a", "c", "b"]);
  });

  it("filters size buckets", () => {
    const result = applyListControls(items, {
      filters: { size: "GTE_1MB" },
      filterDefs: defs,
      sort: { key: null, direction: "asc" },
    });
    assert.deepEqual(result.map((item) => item.id), ["c"]);
  });

  it("filters validated state", () => {
    const result = applyListControls(items, {
      filters: { lastValidated: "NEVER" },
      filterDefs: defs,
      sort: { key: null, direction: "asc" },
    });
    assert.deepEqual(result.map((item) => item.id), ["b"]);
  });
});

describe("paginateItems", () => {
  const items = Array.from({ length: 45 }, (_, index) => ({ id: String(index) }));

  it("returns the first page", () => {
    const { pageItems } = paginateItems(items, 20, 0);
    assert.equal(pageItems.length, 20);
    assert.equal(pageItems[0].id, "0");
  });

  it("returns the remainder on the last page", () => {
    const { pageItems } = paginateItems(items, 20, 2);
    assert.equal(pageItems.length, 5);
  });

  it("clamps pages beyond range", () => {
    const { page, pageCount } = paginateItems(items, 20, 99);
    assert.equal(pageCount, 3);
    assert.equal(page, 2);
  });
});

describe("reorderItems", () => {
  it("moves an item forward", () => {
    assert.deepEqual(reorderItems(["a", "b", "c", "d"], 0, 2), ["b", "c", "a", "d"]);
  });

  it("moves an item backward", () => {
    assert.deepEqual(reorderItems(["a", "b", "c", "d"], 3, 1), ["a", "d", "b", "c"]);
  });
});

describe("draftStorage semantics", () => {
  const DRAFT_PREFIX = "admin_draft_";
  const KEY = "chair-oak";
  const storageKey = `${DRAFT_PREFIX}${KEY}`;

  let store = {};
  const ls = {
    getItem: (key) => store[key] ?? null,
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
  };

  const save = (form, ts) => {
    try {
      ls.setItem(storageKey, JSON.stringify({ ts, form }));
    } catch {
      return;
    }
  };
  const clear = () => {
    try {
      ls.removeItem(storageKey);
    } catch {
      return;
    }
  };
  const load = () => {
    try {
      const raw = ls.getItem(storageKey);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  };

  beforeEach(() => {
    store = {};
  });

  it("loads null when nothing is saved", () => {
    assert.equal(load(), null);
  });

  it("saves and loads the same draft", () => {
    save({ id: "chair" }, 1000);
    const result = load();
    assert.equal(result.ts, 1000);
    assert.equal(result.form.id, "chair");
  });

  it("clears a saved draft", () => {
    save({ id: "chair" }, 1000);
    clear();
    assert.equal(load(), null);
  });
});
