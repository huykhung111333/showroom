import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [
  { default: prisma },
  { createSession },
  { SESSION_COOKIE_NAME },
  { CSRF_COOKIE_NAME },
  { shutdownServer, startServer },
] =
  await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/authService.js"),
    import("../src/lib/sessionService.js"),
    import("../src/lib/csrf.js"),
    import("../src/server.js"),
  ]);

const PASSWORD = "correct-horse-battery";
let server;
let base;
const userIds = [];
const orgIds = [];

async function makeUser({ accountType = "STAFF", status = "ACTIVE", system = true } = {}) {
  const user = await prisma.user.create({
    data: {
      accountType,
      email: `login-${randomUUID()}@example.com`,
      displayName: "Login User",
      passwordHash: bcrypt.hashSync(PASSWORD, 10),
      status,
      systemRoles: system ? { create: { role: "SYSTEM_ADMIN" } } : undefined,
    },
  });
  userIds.push(user.id);
  return user;
}

/** Extract the session + csrf cookies from a login response. */
function authFrom(res) {
  const cookies = res.headers.getSetCookie?.() ?? [res.headers.get("set-cookie") ?? ""];
  const find = (name) => {
    for (const c of cookies) {
      const m = c.match(new RegExp(`${name}=([^;]+)`));
      if (m) return m[1];
    }
    return null;
  };
  const session = find(SESSION_COOKIE_NAME);
  const csrf = find(CSRF_COOKIE_NAME);
  return {
    session,
    csrf,
    cookieHeader: `${SESSION_COOKIE_NAME}=${session}; ${CSRF_COOKIE_NAME}=${csrf}`,
  };
}

function post(path, body, auth) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(auth ? { Cookie: auth.cookieHeader, "X-CSRF-Token": auth.csrf } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${server.address().port}/api/admin/auth`;
});

after(async () => {
  await prisma.loginAttempt.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.organizationMembership.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
  await shutdownServer(server);
});

test("CSRF bootstrap returns a no-store token and matching short-lived httpOnly cookie", async () => {
  const res = await fetch(`${base}/csrf`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");

  const body = await res.json();
  assert.match(body.csrfToken, /^[A-Za-z0-9_-]{40,}$/);

  const csrfCookie = res.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${CSRF_COOKIE_NAME}=`));
  assert.ok(csrfCookie, "issues a CSRF cookie");
  assert.match(csrfCookie, /HttpOnly/i);
  assert.match(csrfCookie, /Max-Age=600/i);
  assert.match(csrfCookie, new RegExp(`^${CSRF_COOKIE_NAME}=${body.csrfToken};`));
});

test("an invalid session cookie is cleared together with its CSRF cookie before returning 401", async () => {
  const res = await fetch(`${base}/me`, {
    headers: {
      Cookie: `${SESSION_COOKIE_NAME}=expired-session; ${CSRF_COOKIE_NAME}=stale-csrf`,
    },
  });
  assert.equal(res.status, 401);

  const cookies = res.headers.getSetCookie();
  assert.ok(
    cookies.some((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=;`)),
    "clears the invalid session cookie",
  );
  assert.ok(
    cookies.some((cookie) => cookie.startsWith(`${CSRF_COOKIE_NAME}=;`)),
    "clears the stale CSRF cookie",
  );
});

test("a valid CUSTOMER session remains intact when it is rejected by the Admin boundary", async () => {
  const customer = await makeUser({ accountType: "CUSTOMER", system: false });
  const { token } = await createSession(customer.id, { maxAgeMs: 60_000 });
  const res = await fetch(`${base}/me`, {
    headers: {
      Cookie: `${SESSION_COOKIE_NAME}=${token}; ${CSRF_COOKIE_NAME}=customer-csrf`,
    },
  });
  assert.equal(res.status, 403);
  assert.equal(
    res.headers.getSetCookie().some((cookie) =>
      cookie.startsWith(`${SESSION_COOKIE_NAME}=;`) || cookie.startsWith(`${CSRF_COOKIE_NAME}=;`)),
    false,
  );
});

test("CSRF bootstrap lets login replace a stale session cookie", async () => {
  const user = await makeUser();
  const bootstrap = await fetch(`${base}/csrf`);
  const bootstrapBody = await bootstrap.json();
  const bootstrapCookie = bootstrap.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith(`${CSRF_COOKIE_NAME}=`))
    .split(";", 1)[0];

  const res = await fetch(`${base}/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: `${SESSION_COOKIE_NAME}=expired-session; ${bootstrapCookie}`,
      "X-CSRF-Token": bootstrapBody.csrfToken,
    },
    body: JSON.stringify({ emailOrUsername: user.email, password: PASSWORD }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).user.email, user.email);
});

test("login succeeds, sets an httpOnly cookie, and never returns a token", async () => {
  const user = await makeUser();
  const res = await post("/login", { emailOrUsername: user.email, password: PASSWORD });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.user.email, user.email);
  assert.deepEqual(body.systemRoles, ["SYSTEM_ADMIN"]);
  assert.ok(body.permissions.includes("system.users.manage"));
  assert.equal("token" in body, false, "must not leak a session token in the body");
  assert.ok(body.csrfToken, "returns the CSRF token in the body for cross-site SPAs");

  const cookies = res.headers.getSetCookie();
  const sessionCookie = cookies.find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`));
  assert.match(sessionCookie, /HttpOnly/i);
  assert.ok(cookies.some((c) => c.startsWith(`${CSRF_COOKIE_NAME}=`)), "issues a CSRF cookie");

  const auth = authFrom(res);
  const me = await fetch(`${base}/me`, { headers: { Cookie: auth.cookieHeader } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.email, user.email);
});

test("organization STAFF login and /me preserve role, scope, permissions, and CSRF contract", async () => {
  const user = await makeUser({ system: false });
  const org = await prisma.organization.create({
    data: { name: `Login Org ${randomUUID()}`, slug: `login-org-${randomUUID()}` },
  });
  orgIds.push(org.id);
  await prisma.organizationMembership.create({
    data: { userId: user.id, organizationId: org.id, role: "ORG_EDITOR" },
  });

  const login = await post("/login", { emailOrUsername: user.email, password: PASSWORD });
  assert.equal(login.status, 200);
  const loginBody = await login.json();
  assert.equal(loginBody.organization.id, org.id);
  assert.equal(loginBody.organizationRole, "ORG_EDITOR");
  assert.deepEqual(loginBody.systemRoles, []);
  assert.ok(loginBody.permissions.includes("org.content.write"));
  assert.ok(loginBody.csrfToken);

  const auth = authFrom(login);
  const me = await fetch(`${base}/me`, { headers: { Cookie: auth.cookieHeader } });
  assert.equal(me.status, 200);
  const meBody = await me.json();
  assert.equal(meBody.organization.id, org.id);
  assert.equal(meBody.organizationRole, "ORG_EDITOR");
  assert.ok(meBody.csrfToken, "/me must re-arm CSRF for the cross-site Admin SPA");
});

test("wrong password and unknown user both return a generic 401", async () => {
  const user = await makeUser();
  const wrong = await post("/login", { emailOrUsername: user.email, password: "wrong-password-x" });
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json()).message, "Invalid credentials");

  const unknown = await post("/login", { emailOrUsername: "nobody@example.com", password: "whatever-1234" });
  assert.equal(unknown.status, 401);
  assert.equal((await unknown.json()).message, "Invalid credentials");
});

test("five failures lock the account (423) even with the right password", async () => {
  const user = await makeUser();
  for (let i = 0; i < 5; i += 1) {
    const res = await post("/login", { emailOrUsername: user.email, password: "bad-password-000" });
    assert.equal(res.status, 401);
  }
  const locked = await post("/login", { emailOrUsername: user.email, password: PASSWORD });
  assert.equal(locked.status, 423);
});

test("disabled users cannot log in", async () => {
  const user = await makeUser({ status: "DISABLED" });
  const res = await post("/login", { emailOrUsername: user.email, password: PASSWORD });
  assert.equal(res.status, 401);
});

test("an org-only user cannot log in after its organization is disabled", async () => {
  const user = await makeUser({ system: false });
  const org = await prisma.organization.create({
    data: { name: `Disabled Login Org ${randomUUID()}`, slug: `disabled-login-${randomUUID()}`, status: "DISABLED" },
  });
  orgIds.push(org.id);
  await prisma.organizationMembership.create({ data: { userId: user.id, organizationId: org.id, role: "ORG_EDITOR" } });

  const res = await post("/login", { emailOrUsername: user.email, password: PASSWORD });
  assert.equal(res.status, 401);
  assert.equal(await prisma.session.count({ where: { userId: user.id } }), 0, "must not mint a fresh session for disabled-org-only access");
});

test("logout revokes the current session", async () => {
  const user = await makeUser();
  const auth = authFrom(await post("/login", { emailOrUsername: user.email, password: PASSWORD }));

  const out = await post("/logout", undefined, auth);
  assert.equal(out.status, 200);

  const me = await fetch(`${base}/me`, { headers: { Cookie: auth.cookieHeader } });
  assert.equal(me.status, 401, "revoked session must no longer authenticate");
});

test("logout-all revokes every session for the user", async () => {
  const user = await makeUser();
  const a = authFrom(await post("/login", { emailOrUsername: user.email, password: PASSWORD }));
  const b = authFrom(await post("/login", { emailOrUsername: user.email, password: PASSWORD }));

  const out = await post("/logout-all", undefined, b);
  assert.equal(out.status, 200);

  for (const auth of [a, b]) {
    const me = await fetch(`${base}/me`, { headers: { Cookie: auth.cookieHeader } });
    assert.equal(me.status, 401);
  }
});

test("cookie-authenticated mutation without a CSRF token is rejected", async () => {
  const user = await makeUser();
  const auth = authFrom(await post("/login", { emailOrUsername: user.email, password: PASSWORD }));

  // Same session cookie, but omit the X-CSRF-Token header.
  const res = await fetch(`${base}/logout`, {
    method: "POST",
    headers: { Cookie: auth.cookieHeader },
  });
  assert.equal(res.status, 403);
});

test("/me requires authentication", async () => {
  const me = await fetch(`${base}/me`);
  assert.equal(me.status, 401);
});

// `base` is only assigned once the server starts in `before()`, so this must
// stay a function evaluated per-test rather than a module-load-time constant.
const usersUrl = () => base.replace("/admin/auth", "/admin/users");

test("a PENDING_PASSWORD_CHANGE user can log in and reach /me, but is blocked from other admin routes", async () => {
  const user = await makeUser({ status: "PENDING_PASSWORD_CHANGE" });
  const login = await post("/login", { emailOrUsername: user.email, password: PASSWORD });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).user.status, "PENDING_PASSWORD_CHANGE");

  const auth = authFrom(login);
  const me = await fetch(`${base}/me`, { headers: { Cookie: auth.cookieHeader } });
  assert.equal(me.status, 200);

  const blocked = await fetch(usersUrl(), { headers: { Cookie: auth.cookieHeader } });
  assert.equal(blocked.status, 403);
});

test("change-password rejects a wrong current password", async () => {
  const user = await makeUser({ status: "PENDING_PASSWORD_CHANGE" });
  const auth = authFrom(await post("/login", { emailOrUsername: user.email, password: PASSWORD }));
  const res = await post(
    "/change-password",
    { currentPassword: "not-the-password", newPassword: "brand-new-password-123" },
    auth,
  );
  assert.equal(res.status, 401);
});

test("change-password rejects a new password that fails the policy", async () => {
  const user = await makeUser({ status: "PENDING_PASSWORD_CHANGE" });
  const auth = authFrom(await post("/login", { emailOrUsername: user.email, password: PASSWORD }));
  const res = await post("/change-password", { currentPassword: PASSWORD, newPassword: "short" }, auth);
  assert.equal(res.status, 400);
});

test("change-password clears PENDING_PASSWORD_CHANGE, unblocks other routes, and revokes other sessions", async () => {
  const user = await makeUser({ status: "PENDING_PASSWORD_CHANGE" });
  const authA = authFrom(await post("/login", { emailOrUsername: user.email, password: PASSWORD }));
  const authB = authFrom(await post("/login", { emailOrUsername: user.email, password: PASSWORD }));

  const res = await post("/change-password", { currentPassword: PASSWORD, newPassword: "brand-new-password-123" }, authA);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).user.status, "ACTIVE");

  const nowAllowed = await fetch(usersUrl(), { headers: { Cookie: authA.cookieHeader } });
  assert.equal(nowAllowed.status, 200, "session A must be unblocked once the password is changed");

  const otherSession = await fetch(`${base}/me`, { headers: { Cookie: authB.cookieHeader } });
  assert.equal(otherSession.status, 401, "every other session must be revoked by a password change");

  const relogin = await post("/login", { emailOrUsername: user.email, password: "brand-new-password-123" });
  assert.equal(relogin.status, 200);
});

test("change-password requires authentication", async () => {
  const res = await post("/change-password", { currentPassword: "x", newPassword: "brand-new-password-123" });
  assert.equal(res.status, 401);
});
