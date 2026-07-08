import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";

process.env.ADMIN_API_KEY ??= "test-admin-key";

const [{ default: prisma }, { SESSION_COOKIE_NAME }, { shutdownServer, startServer }] =
  await Promise.all([
    import("../src/lib/prisma.js"),
    import("../src/lib/sessionService.js"),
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

function sessionCookie(res) {
  const raw = res.headers.get("set-cookie") ?? "";
  const match = raw.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`));
  return match ? `${SESSION_COOKIE_NAME}=${match[1]}` : null;
}

function post(path, body, cookie) {
  return fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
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
  assert.equal("token" in body, false, "must not leak a token in the body");

  const setCookie = res.headers.get("set-cookie") ?? "";
  assert.match(setCookie, new RegExp(`${SESSION_COOKIE_NAME}=`));
  assert.match(setCookie, /HttpOnly/i);

  const me = await fetch(`${base}/me`, { headers: { Cookie: sessionCookie(res) } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.email, user.email);
});

test("wrong password and unknown user both return a generic 401", async () => {
  const user = await makeUser();
  const wrong = await post("/login", { emailOrUsername: user.email, password: "wrong-password-x" });
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json()).message, "Invalid credentials");
  assert.equal(sessionCookie(wrong), null);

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
  const login = await post("/login", { emailOrUsername: user.email, password: PASSWORD });
  const cookie = sessionCookie(login);

  const out = await post("/logout", undefined, cookie);
  assert.equal(out.status, 200);

  const me = await fetch(`${base}/me`, { headers: { Cookie: cookie } });
  assert.equal(me.status, 401, "revoked session must no longer authenticate");
});

test("logout-all revokes every session for the user", async () => {
  const user = await makeUser();
  const a = sessionCookie(await post("/login", { emailOrUsername: user.email, password: PASSWORD }));
  const b = sessionCookie(await post("/login", { emailOrUsername: user.email, password: PASSWORD }));

  const out = await post("/logout-all", undefined, b);
  assert.equal(out.status, 200);

  for (const cookie of [a, b]) {
    const me = await fetch(`${base}/me`, { headers: { Cookie: cookie } });
    assert.equal(me.status, 401);
  }
});

test("/me requires authentication", async () => {
  const me = await fetch(`${base}/me`);
  assert.equal(me.status, 401);
});
