import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const appSource = readFileSync(new URL("../src/admin/AdminApp.jsx", import.meta.url), "utf8");

describe("staff self-service profile route", () => {
  it("is visible to every STAFF actor without a permission gate", () => {
    assert.match(appSource, /labelKey: "profile"[^\n]+href: "\/admin\/profile"/);
    const profileNav = appSource.match(/\{ group: "admin", kinds: \["profile"\][^\n]+/)[0];
    assert.doesNotMatch(profileNav, /anyPermission/);
    assert.match(appSource, /pathname === "\/admin\/profile"/);
  });

  it("mounts the shared security center at the locked staff profile route", () => {
    assert.match(appSource, /href: "\/admin\/profile\/security"/);
    assert.match(appSource, /pathname === "\/admin\/profile\/security"/);
    const securityNav = appSource.match(/\{ group: "admin", kinds: \["security"\][^\n]+/)[0];
    assert.doesNotMatch(securityNav, /anyPermission/);
    assert.match(appSource, /<SecurityPage[^>]+variant="admin"/);
    assert.doesNotMatch(appSource, /href: "\/admin\/security"/);
  });

  it("keeps the pending-password gate ahead of profile rendering", () => {
    const pendingGateIndex = appSource.indexOf('me.user.status === "PENDING_PASSWORD_CHANGE"');
    const profileRenderIndex = appSource.indexOf('{route.kind === "profile" && <StaffProfilePage');
    assert.ok(pendingGateIndex >= 0 && pendingGateIndex < profileRenderIndex);
  });

  it("uses the shared owner profile contract with Admin CSRF and read-only staff context", () => {
    const page = readFileSync(new URL("../src/admin/ProfilePage.jsx", import.meta.url), "utf8");
    assert.match(page, /createProfileApi/);
    assert.match(page, /getCsrfToken/);
    assert.match(page, /systemRoles/);
    assert.match(page, /organizationRole/);
    assert.match(page, /organization\?\.name/);
    assert.match(page, /readOnly/);
    assert.doesNotMatch(page, /name="isHistoryEnabled"/);
    assert.doesNotMatch(page, /updateProfile\(\{[^}]*email/s);
  });
});
