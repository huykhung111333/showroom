import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [{ default: prisma }, { SESSION_COOKIE_NAME }, { CSRF_COOKIE_NAME }, { shutdownServer, startServer }] =
  await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/sessionService.js"),
    import("../src/lib/csrf.js"),
    import("../src/server.js"),
  ]);

const PASSWORD = "correct-horse-battery";
let server;
let base;
const userIds = [];

async function makeUser({ status = "ACTIVE", system = true } = {}) {
  const user = await prisma.user.create({
    data: {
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
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await shutdownServer(server);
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
