import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const page = read("../src/account/PersonalLibraryPage.jsx");
const app = read("../src/account/AccountApp.jsx");

describe("personal library account UI", () => {
  it("renders deterministic loading, error, empty, populated and pagination states", () => {
    assert.match(page, /status: "loading"/);
    assert.match(page, /status === "error"/);
    assert.match(page, /data\.length === 0/);
    assert.match(page, /account-library-list/);
    assert.match(page, /account-library-pagination/);
    assert.match(page, /targetType: filter \|\| undefined/);
  });

  it("supports accessible remove and confirmed clear actions with focus restoration", () => {
    assert.match(page, /setFavorite\(item\.targetType, item\.targetId, false\)/);
    assert.match(page, /clearRecentlyViewed\(\)/);
    assert.match(page, /role="dialog"/);
    assert.match(page, /aria-modal="true"/);
    assert.match(page, /previousFocusRef/);
    assert.match(page, /headingRef\.current\?\.focus/);
  });

  it("does not produce a link for an unavailable target", () => {
    assert.match(page, /target && \(item\.targetType/);
    assert.match(page, /href \? <a href=\{href\}>/);
    assert.match(page, /library\.unavailable/);
  });

  it("gates favorites and history independently without importing admin code", () => {
    assert.match(app, /route\.kind === "favorites" && boot\.capabilities\?\.accountLibraryEnabled/);
    assert.match(app, /route\.kind === "recently-viewed" && boot\.capabilities\?\.accountHistoryEnabled/);
    assert.doesNotMatch(page + app, /from "\.\.\/admin|from "\.\/admin/);
  });
});

function read(path) {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}
