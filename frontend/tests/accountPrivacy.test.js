import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const page = readFileSync(new URL("../src/account/PrivacyPage.jsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/account/AccountApp.jsx", import.meta.url), "utf8");

describe("account privacy center", () => {
  it("disables history through the profile contract and can clear existing rows", () => {
    assert.match(page, /updateProfile\(\{ isHistoryEnabled: false \}\)/);
    assert.match(page, /clearRecentlyViewed\(\)/);
    assert.match(page, /setHistoryEnabled\(false\)/);
  });

  it("requires explicit accessible confirmation and reports outcomes", () => {
    assert.match(page, /<ConfirmDialog/);
    assert.match(page, /role=\{message\.kind === "error" \? "alert" : "status"\}/);
    assert.match(page, /privacy\.errors/);
  });

  it("labels export and closure as future work and gates the route", () => {
    assert.match(page, /privacy\.futureUnavailable/);
    assert.match(page, /privacy\.exportTitle/);
    assert.match(page, /privacy\.closureTitle/);
    assert.match(app, /route\.kind === "privacy"/);
    assert.match(app, /accountHistoryEnabled/);
  });
});
