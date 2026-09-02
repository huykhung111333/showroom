import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const pageSource = readFileSync(new URL("../src/account/SecurityPage.jsx", import.meta.url), "utf8");
const appSource = readFileSync(new URL("../src/account/AccountApp.jsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/account/account.css", import.meta.url), "utf8");

describe("account security page", () => {
  it("validates current, replacement, and confirmation passwords independently", () => {
    assert.match(pageSource, /if \(!values\.currentPassword\) errors\.currentPassword = "required"/);
    assert.match(pageSource, /values\.newPassword\.length < 12 \|\| values\.newPassword\.length > 128/);
    assert.match(pageSource, /values\.confirmPassword !== values\.newPassword/);
  });

  it("uses the shared profile client and an accessible in-app confirmation", () => {
    assert.match(pageSource, /profileApi/);
    assert.doesNotMatch(pageSource, /window\.confirm/);
    assert.doesNotMatch(pageSource, /globalThis\.fetch|function createSecurityApi/);
    assert.match(pageSource, /role="dialog"/);
    assert.match(pageSource, /aria-modal="true"/);
    assert.match(pageSource, /onKeyDown/);
    assert.match(styles, /\.account-confirm-overlay/);
    assert.match(styles, /\.account-confirm-dialog/);
  });

  it("keeps the customer route behind profile capability and session checks", () => {
    assert.match(appSource, /route\.kind === "security" && boot\.me && boot\.capabilities\?\.accountProfileEnabled/);
    assert.match(appSource, /href="\/account\/security"/);
    assert.match(appSource, /onSignedOut=\{handleSessionExpired\}/);
  });

  it("offers a password-confirmed Google link flow without exposing OAuth secrets to the browser", () => {
    const profileApiSource = readFileSync(new URL("../src/account/profileApi.js", import.meta.url), "utf8");
    assert.match(pageSource, /startGoogleLink/);
    assert.match(pageSource, /googleLink/);
    assert.match(profileApiSource, /"\/api\/profile\/google\/link"/);
    assert.doesNotMatch(profileApiSource, /GOOGLE_OAUTH_CLIENT_SECRET|clientSecret/);
  });
});
