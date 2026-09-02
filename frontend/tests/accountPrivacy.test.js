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

  it("ACC-004: exports data via profileApi and triggers a client-side download, gated by the privacy route", () => {
    assert.match(page, /profileApi\.exportData\(\)/);
    assert.match(page, /new Blob\(\[JSON\.stringify\(data/);
    assert.match(page, /privacy\.exportTitle/);
    assert.match(app, /route\.kind === "privacy"/);
    assert.match(app, /accountHistoryEnabled/);
  });

  it("ACC-004: account closure requires a re-entered password and never auto-confirms", () => {
    assert.match(page, /profileApi\.closeAccount\(closure\.password\)/);
    assert.match(page, /type="password"/);
    assert.match(page, /privacy\.closureTitle/);
    assert.match(page, /privacy\.closureErrors\.\$\{closure\.error\}/);
  });

  it("uses a separate Google reauthentication start endpoint for Google-only accounts", () => {
    const profileApiSource = readFileSync(new URL("../src/account/profileApi.js", import.meta.url), "utf8");
    assert.match(page, /startGoogleClosure/);
    assert.match(page, /googleAuthEnabled/);
    assert.match(profileApiSource, /"\/api\/profile\/google\/close"/);
  });
});
