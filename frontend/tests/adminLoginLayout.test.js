import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(new URL("../src/admin/AdminApp.jsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/admin/admin.css", import.meta.url), "utf8");
const vi = JSON.parse(readFileSync(new URL("../src/i18n/locales/vi/admin.json", import.meta.url), "utf8"));
const en = JSON.parse(readFileSync(new URL("../src/i18n/locales/en/admin.json", import.meta.url), "utf8"));

describe("admin login split layout", () => {
  it("separates operational context from the sign-in form", () => {
    for (const className of [
      "admin-login-layout",
      "admin-login-context",
      "admin-login-context__content",
      "admin-login-context__features",
      "admin-login-form-panel",
      "admin-login-card--sign-in",
    ]) {
      assert.ok(source.includes(className), `AdminLoginScreen must render .${className}`);
      assert.ok(styles.includes(`.${className}`), `admin.css must style .${className}`);
    }

    assert.match(styles, /\.admin-login-layout\s*\{[^}]*grid-template-columns:/s);
  });

  it("does not reserve a scrollbar at supported desktop heights", () => {
    assert.match(
      styles,
      /\.admin-login-screen\s*\{[^}]*overflow:\s*hidden;/s,
      "the viewport shell should not expose an inactive scrollbar",
    );
    assert.match(
      styles,
      /\.admin-login-layout\s*\{[^}]*height:\s*100%;[^}]*min-height:\s*0;/s,
      "the split layout should stay constrained to the viewport",
    );
    assert.match(
      styles,
      /@media\s*\(max-height:\s*719px\)[\s\S]*?\.admin-login-screen\s*\{[^}]*overflow-y:\s*auto;/,
      "short viewports should remain scrollable",
    );
  });

  it("keeps the production sign-in contract and accessible feedback intact", () => {
    assert.ok(source.includes("loginAdmin(username.trim(), password)"));
    assert.ok(source.includes('autoComplete="username"'));
    assert.ok(source.includes('autoComplete="current-password"'));
    assert.ok(source.includes('role="alert"'));
    assert.ok(source.includes("disabled={loading || !username.trim() || !password}"));
  });

  it("does not apply the split shell to forced password change", () => {
    const forcedPasswordScreen = source.slice(
      source.indexOf("function ForcedPasswordChangeScreen"),
      source.indexOf("function parseAdminRoute"),
    );

    assert.ok(forcedPasswordScreen.includes("admin-password-change-screen"));
    assert.doesNotMatch(forcedPasswordScreen, /admin-login-layout|admin-login-context|admin-login-form-panel/);
  });

  it("provides complete Vietnamese and English operational copy", () => {
    const keys = [
      "workspaceLabel",
      "contextEyebrow",
      "contextTitle",
      "contextDescription",
      "featureProducts",
      "featurePublishing",
      "featureAssets",
      "restrictedAccess",
      "accessNote",
    ];

    for (const key of keys) {
      assert.equal(typeof vi.login[key], "string", `vi login.${key} must exist`);
      assert.ok(vi.login[key].trim(), `vi login.${key} must not be empty`);
      assert.equal(typeof en.login[key], "string", `en login.${key} must exist`);
      assert.ok(en.login[key].trim(), `en login.${key} must not be empty`);
    }
  });
});
