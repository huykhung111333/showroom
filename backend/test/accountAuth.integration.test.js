import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";

process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
process.env.NODE_ENV = "test";

const [{ default: prisma }, { SESSION_COOKIE_NAME }, { CSRF_COOKIE_NAME }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/sessionService.js"),
  import("../src/lib/csrf.js"),
  import("../src/server.js"),
]);

let server;
let base;
const userIds = [];
const PASSWORD = "correct-horse-battery";

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await prisma.loginAttempt.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await shutdownServer(server);
});

function cookiesFrom(response) {
  const cookies = response.headers.getSetCookie();
  const value = (name) => cookies.find((cookie) => cookie.startsWith(`${name}=`))?.match(new RegExp(`${name}=([^;]+)`))?.[1];
  const session = value(SESSION_COOKIE_NAME);
  const csrf = value(CSRF_COOKIE_NAME);
  return { session, csrf, header: `${SESSION_COOKIE_NAME}=${session}; ${CSRF_COOKIE_NAME}=${csrf}` };
}

test("CUSTOMER register creates a profile, session, and allowlisted response", async () => {
  const email = `customer-${randomUUID()}@example.com`;
  const response = await fetch(`${base}/account/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `  ${email.toUpperCase()} `, password: PASSWORD, displayName: " Customer ", role: "SYSTEM_ADMIN" }),
  });
  assert.equal(response.status, 400, "unknown privilege fields are rejected");

  const registered = await fetch(`${base}/account/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `  ${email.toUpperCase()} `, password: PASSWORD, displayName: " Customer " }),
  });
  assert.equal(registered.status, 201);
  const body = await registered.json();
  userIds.push(body.user.id);
  assert.equal(body.user.email, email);
  assert.equal(body.user.accountType, "CUSTOMER");
  assert.equal(body.user.displayName, "Customer");
  assert.equal("avatarKey" in body.profile, false);
  assert.ok(body.csrfToken);

  const auth = cookiesFrom(registered);
  const me = await fetch(`${base}/account/auth/me`, { headers: { Cookie: auth.header } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.id, body.user.id);

  const admin = await fetch(`${base}/admin/showrooms`, { headers: { Cookie: auth.header } });
  assert.equal(admin.status, 403);

  const logout = await fetch(`${base}/account/auth/logout`, {
    method: "POST",
    headers: { Cookie: auth.header, "X-CSRF-Token": auth.csrf },
  });
  assert.equal(logout.status, 204);
});

test("account login accepts CUSTOMER and rejects STAFF with the same generic error", async () => {
  const customer = await prisma.user.create({
    data: {
      email: `login-customer-${randomUUID()}@example.com`,
      displayName: "Login Customer",
      passwordHash: bcrypt.hashSync(PASSWORD, 12),
      accountType: "CUSTOMER",
      profile: { create: {} },
    },
  });
  userIds.push(customer.id);
  const staff = await prisma.user.create({
    data: {
      email: `login-staff-${randomUUID()}@example.com`,
      displayName: "Login Staff",
      passwordHash: bcrypt.hashSync(PASSWORD, 10),
      systemRoles: { create: { role: "SYSTEM_EDITOR" } },
    },
  });
  userIds.push(staff.id);

  const login = async (email) => fetch(`${base}/account/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, rememberMe: true }),
  });
  assert.equal((await login(customer.email)).status, 200);
  const staffResponse = await login(staff.email);
  assert.equal(staffResponse.status, 401);
  assert.equal((await staffResponse.json()).message, "Invalid credentials");
  const unknown = await login(`unknown-${randomUUID()}@example.com`);
  assert.equal(unknown.status, 401);
  assert.equal((await unknown.json()).message, "Invalid credentials");
});
