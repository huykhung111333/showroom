import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const appSource = readFileSync(new URL("../src/admin/AdminApp.jsx", import.meta.url), "utf8");

describe("staff self-service profile route", () => {
  it("moves staff self-service navigation into the avatar menu beside logout", () => {
    assert.match(appSource, /AdminProfileMenu/);
    assert.match(appSource, /admin-sidebar-footer[\s\S]*AdminProfileMenu[\s\S]*admin-sidebar-logout/);
    assert.doesNotMatch(appSource, /\{ group: "admin", kinds: \["profile"\]/);
    assert.match(appSource, /pathname === "\/admin\/profile"/);
  });

  it("mounts the shared security center at the locked staff profile route", () => {
    assert.match(appSource, /pathname === "\/admin\/profile\/security"/);
    assert.match(appSource, /<SecurityPage[^>]+variant="admin"/);
    assert.doesNotMatch(appSource, /href: "\/admin\/security"/);
  });

  it("keeps the avatar menu keyboard-accessible and extensible", () => {
    const menu = readFileSync(new URL("../src/admin/AdminProfileMenu.jsx", import.meta.url), "utf8");
    assert.match(menu, /const MENU_ITEMS/);
    assert.match(menu, /aria-haspopup="menu"/);
    assert.match(menu, /role="menu"/);
    assert.match(menu, /event\.key === "Escape"/);
    assert.match(menu, /pointerdown/);
    assert.match(menu, /ChevronRight/);
    const styles = readFileSync(new URL("../src/admin/admin.css", import.meta.url), "utf8");
    assert.match(styles, /\.admin-profile-menu__popover[\s\S]*position: fixed[\s\S]*left: calc\(var\(--adm-sidebar-current\) \+ 0\.5rem\)/);
  });

  it("centers avatar initials and gives the floating menu an opaque admin surface", () => {
    const styles = readFileSync(new URL("../src/admin/admin.css", import.meta.url), "utf8");
    const avatarStyle = styles.match(/\.admin-profile-menu__avatar--initials\s*\{[^}]*\}/)?.[0] ?? "";
    assert.match(avatarStyle, /place-items: center/);
    assert.match(avatarStyle, /line-height: 1/);
    assert.doesNotMatch(avatarStyle, /letter-spacing/);
    assert.match(styles, /\.admin-profile-menu__popover[\s\S]*background: var\(--adm-card\)/);
  });

  it("keeps the pending-password gate ahead of profile rendering", () => {
    const pendingGateIndex = appSource.indexOf('me.user.status === "PENDING_PASSWORD_CHANGE"');
    const profileRenderIndex = appSource.indexOf('{route.kind === "profile" && <StaffProfilePage');
    assert.ok(pendingGateIndex >= 0 && pendingGateIndex < profileRenderIndex);
  });

  it("uses the shared owner profile contract with Admin CSRF and read-only staff context", () => {
    const page = readFileSync(new URL("../src/admin/ProfilePage.jsx", import.meta.url), "utf8");
    const security = readFileSync(new URL("../src/account/SecurityPage.jsx", import.meta.url), "utf8");
    assert.match(page, /createProfileApi/);
    assert.match(page, /getCsrfToken/);
    assert.match(page, /systemRoles/);
    assert.match(page, /organizationRole/);
    assert.match(page, /organization\?\.name/);
    assert.match(page, /ProfileFact/);
    assert.doesNotMatch(page, /name="isHistoryEnabled"/);
    assert.doesNotMatch(page, /updateProfile\(\{[^}]*email/s);
    assert.match(page, /admin-self-service/);
    assert.match(security, /admin-self-service/);
  });

  it("presents staff profile and security as task-focused panels instead of generic forms", () => {
    const profile = readFileSync(new URL("../src/admin/ProfilePage.jsx", import.meta.url), "utf8");
    const security = readFileSync(new URL("../src/account/SecurityPage.jsx", import.meta.url), "utf8");
    assert.match(profile, /admin-profile-hero/);
    assert.match(profile, /admin-self-service-panel/);
    assert.match(profile, /admin-profile-facts/);
    assert.match(security, /admin-security-overview/);
    assert.match(security, /admin-self-service-panel/);
    assert.match(security, /const Title = variant === "admin" \? "h2" : "h1"/);
  });

  it("keeps profile recovery and security metrics unambiguous", () => {
    const profile = readFileSync(new URL("../src/admin/ProfilePage.jsx", import.meta.url), "utf8");
    const security = readFileSync(new URL("../src/account/SecurityPage.jsx", import.meta.url), "utf8");
    assert.match(profile, /AdminProfileSkeleton/);
    assert.match(profile, /retryProfile/);
    assert.match(profile, /profile\.identityDescription/);
    assert.match(profile, /profile\.preferencesDescription/);
    assert.doesNotMatch(profile, /label=\{t\("profile\.accountType"\)/);
    assert.match(security, /<dl className="admin-security-overview"/);
    assert.match(security, /security\.otherSessions/);
    assert.match(security, /AdminSecuritySessionsSkeleton/);
  });

  it("offers a keyboard shortcut past the persistent admin navigation", () => {
    assert.match(appSource, /className="admin-skip-link" href="#admin-main"/);
    assert.match(appSource, /id="admin-main"/);
  });

  it("keeps the desktop rail accessible and lets it temporarily expand on hover or keyboard focus", () => {
    const styles = readFileSync(new URL("../src/admin/admin.css", import.meta.url), "utf8");
    assert.match(appSource, /data-sidebar-mode=\{sidebarMode\}/);
    assert.match(appSource, /admin-sidebar-slot--rail/);
    assert.match(appSource, /admin-sidebar-slot--peek/);
    assert.match(appSource, /admin-sidebar-footer__actions/);
    assert.match(appSource, /onFocusCapture/);
    assert.match(appSource, /aria-label=\{label\}/);
    assert.match(styles, /\.admin-sidebar--rail:not\(\.admin-sidebar--peek\)/);
    assert.match(styles, /\.admin-sidebar-slot--rail:not\(\.admin-sidebar-slot--peek\)[\s\S]*overflow: hidden/);
    assert.match(styles, /\.admin-sidebar-slot--peek[\s\S]*z-index: var\(--adm-z-sidebar\)/);
    assert.match(styles, /\.admin-sidebar--rail[\s\S]*transition: width/);
    assert.match(styles, /\.admin-sidebar--peek[\s\S]*background: var\(--adm-panel\)/);
    assert.match(styles, /\.admin-sidebar\s*\{[^}]*overflow-x: hidden[^}]*scrollbar-width: none/s);
    assert.match(styles, /\.admin-sidebar--rail:not\(\.admin-sidebar--peek\) \.admin-sidebar-footer__actions\s*\{[^}]*flex-direction: column/s);
    assert.match(styles, /--adm-sidebar-current: var\(--adm-sidebar-rail\)/);
  });
});
