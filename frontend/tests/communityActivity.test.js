import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const page = read("../src/account/CommunityActivityPage.jsx");
const app = read("../src/account/AccountApp.jsx");
const routes = read("../src/account/accountRoutes.js");
const api = read("../src/account/communityApi.js");

describe("customer community activity UI", () => {
  it("keeps activity behind the Community capability and an explicit account route", () => {
    assert.match(routes, /\["\/account\/community", "community"\]/);
    assert.match(app, /route\.kind === "community" && boot\.me && boot\.capabilities\?\.customerCommunityEnabled/);
    assert.match(app, /href="\/account\/community"/);
  });

  it("uses the owner-scoped account API with CSRF for list, edit, and delete", () => {
    assert.match(api, /"X-CSRF-Token"/);
    assert.match(api, /\/api\/account\/community\$\{path\}/);
    assert.match(api, /request\(`\/\$\{collection\}/);
    assert.match(api, /method: "PATCH"/);
    assert.match(api, /method: "DELETE"/);
  });

  it("renders loading, error, empty, edit and confirmed-delete states without Admin imports", () => {
    assert.match(page, /status: "loading"/);
    assert.match(page, /status === "error"/);
    assert.match(page, /data\.length === 0/);
    assert.match(page, /textarea/);
    assert.match(page, /ConfirmDialog/);
    assert.doesNotMatch(page, /from "\.\.\/admin|from "\.\/admin/);
  });
});

function read(path) {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}
