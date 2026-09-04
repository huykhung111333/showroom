import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const source = readFileSync(new URL("../src/admin/AdminApp.jsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../src/admin/admin.css", import.meta.url), "utf8");
const vi = JSON.parse(readFileSync(new URL("../src/i18n/locales/vi/admin.json", import.meta.url), "utf8"));
const en = JSON.parse(readFileSync(new URL("../src/i18n/locales/en/admin.json", import.meta.url), "utf8"));

describe("admin login split layout", () => {
  it("uses a dedicated, actionable session-checking journey instead of a table skeleton", () => {
    assert.match(
      source,
      /authStatus === "checking"[\s\S]*?<AdminAuthCheckingScreen\b/,
      "initial auth verification must use a purpose-built status screen",
    );
    assert.match(source, /function AdminAuthCheckingScreen\(\{ isSlow, onRetry \}\)/);
    assert.match(source, /aria-live="polite"/);
    assert.match(source, /authState\.checkingTitle/);
    assert.match(source, /authState\.slowTitle/);
    assert.match(source, /isSlow[\s\S]*?onClick=\{onRetry\}/);
    assert.doesNotMatch(
      source.slice(source.indexOf('if (authStatus === "checking")'), source.indexOf('if (authStatus === "error"')),
      /AdminRouteLoading|ListLoadingState/,
      "auth verification must not look like an empty admin table",
    );
  });

  it("keeps auth failure copy readable and offers a clear escape route", () => {
    assert.match(source, /function AdminAuthErrorScreen\(\{ kind, retryCount, onRetry, onContinue \}\)/);
    assert.match(source, /const AUTH_RETRY_MIN_VISIBLE_MS = 650/);
    assert.match(source, /retryCount > 0[\s\S]*?authState\.retryFailed/);
    assert.match(source, /authState\.backToSignIn/);
    assert.match(source, /authState\.openAccount/);
    assert.match(source, /className="admin-auth-state__actions"/);
    assert.match(
      styles,
      /\.admin-auth-state h1\s*\{[^}]*font-size:\s*clamp\([^}]*line-height:\s*1\.15;[^}]*overflow-wrap:\s*anywhere;/s,
      "localized auth headings must not overlap or overflow",
    );
  });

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

  it("uses a readable type scale for sign-in fields and feedback", () => {
    assert.match(styles, /\.admin-login-field span\s*\{[^}]*font-size:\s*13px;/s);
    assert.match(styles, /\.admin-login-field input\s*\{[^}]*font-size:\s*14px;/s);
    assert.match(styles, /\.admin-login-submit\s*\{[^}]*font-size:\s*14px;/s);
    assert.match(styles, /\.admin-login-card--sign-in \.admin-error\s*\{[^}]*font-size:\s*13px;/s);
    assert.match(styles, /\.admin-login-access-note\s*\{[^}]*font-size:\s*13px;/s);
    assert.match(styles, /\.admin-login-context__features li\s*\{[^}]*font-size:\s*14px;/s);
  });

  it("keeps the production sign-in contract and accessible feedback intact", () => {
    assert.ok(source.includes("loginAdmin(username, password)"));
    assert.ok(source.includes('autoComplete="username"'));
    assert.ok(source.includes('autoComplete="current-password"'));
    assert.ok(source.includes('name="username"'));
    assert.ok(source.includes('name="password"'));
    assert.ok(source.includes('role="alert"'));
    assert.ok(source.includes("disabled={loading}"));
  });

  it("keeps browser-autofilled credentials submittable", () => {
    assert.ok(source.includes("new FormData(e.currentTarget)"));
    assert.ok(source.includes('required'));
    assert.ok(source.includes("disabled={loading}"));
  });

  it("centers the password-visibility control inside the password field", () => {
    assert.match(styles, /\.admin-login-password-input\s*\{[^}]*height:\s*3rem;/s);
    assert.match(styles, /\.admin-login-password-input input\s*\{[^}]*display:\s*block;/s);
    assert.match(styles, /\.admin-login-password-toggle\s*\{[^}]*transform:\s*translateY\(-50%\);/s);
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

    for (const key of [
      "checkingEyebrow",
      "checkingTitle",
      "checkingDescription",
      "slowTitle",
      "slowDescription",
      "unavailableEyebrow",
      "unavailableTitle",
      "unavailableDescription",
      "nextStep",
      "retryFailed",
      "retry",
      "backToSignIn",
      "openAccount",
    ]) {
      assert.equal(typeof vi.authState[key], "string", `vi authState.${key} must exist`);
      assert.ok(vi.authState[key].trim(), `vi authState.${key} must not be empty`);
      assert.equal(typeof en.authState[key], "string", `en authState.${key} must exist`);
      assert.ok(en.authState[key].trim(), `en authState.${key} must not be empty`);
    }
  });
});
