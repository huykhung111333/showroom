import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildListUrl, normalizeCatalogListSearch, parseCatalogListParams, parseListParams } from "../src/admin/adminListUrlParams.js";

describe("parseListParams", () => {
  it("returns statusDefault when the URL has no status param", () => {
    assert.equal(parseListParams("", { statusDefault: "ALL" }).status, "ALL");
    assert.equal(parseListParams("", { statusDefault: "SUBMITTED" }).status, "SUBMITTED");
  });

  it("reads an explicit status from the URL over the default", () => {
    assert.equal(parseListParams("?status=DISABLED", { statusDefault: "ALL" }).status, "DISABLED");
  });

  it("defaults q/sort/targetType/spaceType to empty string and order to asc", () => {
    const result = parseListParams("");
    assert.equal(result.q, "");
    assert.equal(result.sort, "");
    assert.equal(result.targetType, "");
    assert.equal(result.spaceType, "");
    assert.equal(result.order, "asc");
  });

  it("reads an explicit spaceType from the URL (Showrooms-only filter)", () => {
    assert.equal(parseListParams("?spaceType=BOUNDED_ROOM").spaceType, "BOUNDED_ROOM");
  });

  it("reads the missing-preview filter from a product URL", () => {
    assert.equal(parseListParams("?missingPreview=true").missingPreview, true);
    assert.equal(parseListParams("?missingPreview=false").missingPreview, false);
  });

  it("reads order=desc explicitly but treats anything else as asc", () => {
    assert.equal(parseListParams("?order=desc").order, "desc");
    assert.equal(parseListParams("?order=bogus").order, "asc");
    assert.equal(parseListParams("?order=ASC").order, "asc");
  });

  it("clamps a negative or missing offset to 0", () => {
    assert.equal(parseListParams("").offset, 0);
    assert.equal(parseListParams("?offset=-5").offset, 0);
    assert.equal(parseListParams("?offset=abc").offset, 0);
  });

  it("parses a positive offset", () => {
    assert.equal(parseListParams("?offset=40").offset, 40);
  });

  it("parses a positive list limit and falls back to the catalog default", () => {
    assert.equal(parseListParams("?limit=50").limit, 50);
    assert.equal(parseListParams("?limit=invalid").limit, 20);
  });

  it("caps URL limits to the backend catalog maximum", () => {
    assert.equal(parseListParams("?limit=1000").limit, 100);
    assert.equal(parseCatalogListParams("?limit=1000").limit, 100);
  });

  it("parses every field together from a realistic URL", () => {
    const result = parseListParams("?status=ACTIVE&q=acme&sort=name&order=desc&offset=20", { statusDefault: "ALL" });
    assert.deepEqual(result, { status: "ACTIVE", q: "acme", sort: "name", order: "desc", targetType: "", spaceType: "", missingPreview: false, limit: 20, offset: 20 });
  });
});

describe("buildListUrl", () => {
  it("writes a new key onto an empty search string", () => {
    assert.equal(buildListUrl("/admin/users", "", { status: "ACTIVE" }), "/admin/users?status=ACTIVE");
  });

  it("returns the bare basePath when the resulting search is empty", () => {
    assert.equal(buildListUrl("/admin/users", "", { status: "" }), "/admin/users");
  });

  it("preserves existing params not mentioned in updates", () => {
    const url = buildListUrl("/admin/users", "?status=ACTIVE&q=acme", { sort: "email" });
    const params = new URLSearchParams(url.split("?")[1]);
    assert.equal(params.get("status"), "ACTIVE");
    assert.equal(params.get("q"), "acme");
    assert.equal(params.get("sort"), "email");
  });

  it("deletes a key when its update value is falsy", () => {
    const url = buildListUrl("/admin/users", "?status=ACTIVE", { status: "" });
    assert.equal(new URLSearchParams(url.split("?")[1] ?? "").has("status"), false);
  });

  it("resets offset to page 1 when a non-offset filter changes", () => {
    const url = buildListUrl("/admin/users", "?offset=40&status=ACTIVE", { status: "DISABLED" });
    assert.equal(new URLSearchParams(url.split("?")[1]).has("offset"), false);
  });

  it("keeps offset out of the URL when explicitly navigating back to page 1 (empty offset update)", () => {
    const url = buildListUrl("/admin/users", "?offset=40", { offset: "" });
    assert.equal(new URLSearchParams(url.split("?")[1] ?? "").has("offset"), false);
  });

  it("sets a non-zero offset when explicitly paginating", () => {
    const url = buildListUrl("/admin/users", "?status=ACTIVE", { offset: "20" });
    const params = new URLSearchParams(url.split("?")[1]);
    assert.equal(params.get("offset"), "20");
    assert.equal(params.get("status"), "ACTIVE", "an explicit offset update must not clear unrelated filters");
  });
});

describe("catalog list URL contract", () => {
  it("parses shared paging, view and modal state", () => {
    assert.deepEqual(
      parseCatalogListParams("?q=studio&status=PUBLIC&sort=name&order=desc&limit=40&offset=80&view=cards&modal=edit&item=env-1", { views: ["table", "cards"] }),
      { q: "studio", status: "PUBLIC", sort: "name", order: "desc", limit: 40, offset: 80, view: "cards", modal: "edit", item: "env-1" },
    );
  });

  it("normalizes an environment legacy filter and editor deep link", () => {
    assert.equal(
      normalizeCatalogListSearch("?defaultState=DEFAULT&edit=env-1", { legacyDefaultState: true, legacyModalKey: "edit" }),
      "?isDefault=true&modal=edit&item=env-1",
    );
  });

  it("keeps unrelated URL state while removing migrated legacy keys", () => {
    assert.equal(
      normalizeCatalogListSearch("?q=night&offset=20&defaultState=NON_DEFAULT", { legacyDefaultState: true }),
      "?q=night&offset=20&isDefault=false",
    );
  });

  it("keeps the current page while opening or closing a catalog modal", () => {
    const url = buildListUrl("/admin/environments", "?offset=40", { modal: "edit", item: "studio" });
    assert.equal(new URLSearchParams(url.split("?")[1]).get("offset"), "40");
  });
});
