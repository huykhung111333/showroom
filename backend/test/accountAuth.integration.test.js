import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";

process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
process.env.NODE_ENV = "test";

const [
  { default: prisma },
  { SESSION_COOKIE_NAME },
  { CSRF_COOKIE_NAME },
  { shutdownServer, startServer },
  { clearSentEmailLogForTests, getSentEmailLogForTests },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/sessionService.js"),
  import("../src/lib/csrf.js"),
  import("../src/server.js"),
  import("../src/lib/emailService.js"),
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
  await prisma.accountToken.deleteMany({ where: { userId: { in: userIds } } });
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

function register(body) {
  return fetch(`${base}/account/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function extractToken(url) {
  return new URL(url).searchParams.get("token");
}

test("CUSTOMER register rejects unknown privilege fields", async () => {
  const email = `customer-${randomUUID()}@example.com`;
  const response = await register({ email, password: PASSWORD, displayName: "Customer", role: "SYSTEM_ADMIN" });
  assert.equal(response.status, 400, "unknown privilege fields are rejected");
});

test("ACC-002: register never mints a session; it responds generically and does not gate login", async () => {
  const email = `customer-${randomUUID()}@example.com`;
  clearSentEmailLogForTests();

  const registered = await register({ email: `  ${email.toUpperCase()} `, password: PASSWORD, displayName: " Customer ", returnTo: "/products/chair" });
  assert.equal(registered.status, 202);
  const body = await registered.json();
  assert.ok(body.message);
  assert.equal(registered.headers.getSetCookie().length, 0, "register must not set a session cookie");

  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  userIds.push(user.id);
  assert.equal(user.accountType, "CUSTOMER");
  assert.equal(user.displayName, "Customer");
  assert.equal(user.emailVerifiedAt, null);

  const sent = getSentEmailLogForTests();
  const verificationEmail = sent.find((entry) => entry.to === email && entry.subject === "Verify your email");
  assert.ok(verificationEmail, "a verification email must be sent to a new registrant");
  assert.equal(new URL(verificationEmail.text.match(/https?:\/\/\S+/)[0]).searchParams.get("returnTo"), "/products/chair");

  // Login works immediately — verification is not a gate.
  const login = await fetch(`${base}/account/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.equal(login.status, 200);
  const auth = cookiesFrom(login);
  const me = await fetch(`${base}/account/auth/me`, { headers: { Cookie: auth.header } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.id, user.id);

  const admin = await fetch(`${base}/admin/showrooms`, { headers: { Cookie: auth.header } });
  assert.equal(admin.status, 403);

  const logout = await fetch(`${base}/account/auth/logout`, {
    method: "POST",
    headers: { Cookie: auth.header, "X-CSRF-Token": auth.csrf },
  });
  assert.equal(logout.status, 204);
});

test("ACC-002: registering an already-used email responds identically and does not create a duplicate", async () => {
  const email = `customer-${randomUUID()}@example.com`;
  const first = await register({ email, password: PASSWORD, displayName: "First" });
  const firstBody = await first.json();
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  userIds.push(user.id);

  clearSentEmailLogForTests();
  const second = await register({ email, password: "another-strong-password", displayName: "Second Attempt" });
  const secondBody = await second.json();

  assert.equal(second.status, first.status);
  assert.deepEqual(secondBody, firstBody, "response body must not reveal the email was already registered");
  assert.equal(second.headers.getSetCookie().length, 0);

  const count = await prisma.user.count({ where: { email } });
  assert.equal(count, 1, "no duplicate account is created");
  const stillOriginalName = await prisma.user.findUniqueOrThrow({ where: { email } });
  assert.equal(stillOriginalName.displayName, "First", "the existing account is not overwritten");

  const notice = getSentEmailLogForTests().find((entry) => entry.to === email && entry.subject.includes("Someone tried"));
  assert.ok(notice, "the existing account owner is notified instead of leaking existence to the requester");
});

test("ACC-002: verify-email marks the account verified and the token is single-use", async () => {
  const email = `customer-${randomUUID()}@example.com`;
  clearSentEmailLogForTests();
  await register({ email, password: PASSWORD, displayName: "Verify Me" });
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  userIds.push(user.id);

  const verifyEmail = getSentEmailLogForTests().find((entry) => entry.to === email);
  const token = extractToken(verifyEmail.text.match(/https?:\/\/\S+/)[0]);

  const verified = await fetch(`${base}/account/auth/verify-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  assert.equal(verified.status, 200);
  const afterVerify = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.ok(afterVerify.emailVerifiedAt);

  const replay = await fetch(`${base}/account/auth/verify-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  assert.equal(replay.status, 400, "a used token must be rejected on replay");
});

test("ACC-002: verify-email rejects an invalid token generically", async () => {
  const response = await fetch(`${base}/account/auth/verify-email`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "not-a-real-token" }),
  });
  assert.equal(response.status, 400);
});

test("ACC-002: resend-verification responds identically for a real and an unknown email", async () => {
  const email = `customer-${randomUUID()}@example.com`;
  await register({ email, password: PASSWORD, displayName: "Resend Me" });
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  userIds.push(user.id);

  const resend = (target) => fetch(`${base}/account/auth/resend-verification`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: target }),
  });
  const real = await resend(email);
  const unknown = await resend(`unknown-${randomUUID()}@example.com`);
  assert.equal(real.status, unknown.status);
  assert.deepEqual(await real.json(), await unknown.json());
});

test("ACC-003: forgot-password + reset-password revokes existing sessions and rejects the old password", async () => {
  const email = `customer-${randomUUID()}@example.com`;
  await register({ email, password: PASSWORD, displayName: "Reset Me" });
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  userIds.push(user.id);

  const login = await fetch(`${base}/account/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const auth = cookiesFrom(login);
  const meBeforeReset = await fetch(`${base}/account/auth/me`, { headers: { Cookie: auth.header } });
  assert.equal(meBeforeReset.status, 200);

  clearSentEmailLogForTests();
  const forgot = (target, returnTo) => fetch(`${base}/account/auth/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: target, returnTo }),
  });
  const real = await forgot(email, "/showrooms/studio");
  const unknown = await forgot(`unknown-${randomUUID()}@example.com`);
  assert.equal(real.status, unknown.status);
  assert.deepEqual(await real.json(), await unknown.json());

  const resetEmail = getSentEmailLogForTests().find((entry) => entry.to === email);
  assert.equal(new URL(resetEmail.text.match(/https?:\/\/\S+/)[0]).searchParams.get("returnTo"), "/showrooms/studio");
  const token = extractToken(resetEmail.text.match(/https?:\/\/\S+/)[0]);
  const newPassword = "a-completely-different-password";
  const reset = await fetch(`${base}/account/auth/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, newPassword }),
  });
  assert.equal(reset.status, 200);
  // The pre-reset session/CSRF cookies must be cleared client-side too —
  // otherwise a stale CSRF cookie lingers in the browser and makes the very
  // next login attempt fail with a spurious 403 (double-submit CSRF has a
  // cookie to compare against but no reason for the client to send a
  // matching header after a fresh page load).
  const clearedCookies = reset.headers.getSetCookie();
  assert.ok(clearedCookies.some((c) => c.startsWith(`${SESSION_COOKIE_NAME}=;`)), "reset-password must clear the session cookie");
  assert.ok(clearedCookies.some((c) => c.startsWith(`${CSRF_COOKIE_NAME}=;`)), "reset-password must clear the CSRF cookie");

  const meAfterReset = await fetch(`${base}/account/auth/me`, { headers: { Cookie: auth.header } });
  assert.equal(meAfterReset.status, 401, "the pre-reset session must be revoked");

  const oldPasswordLogin = await fetch(`${base}/account/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.equal(oldPasswordLogin.status, 401);

  const newPasswordLogin = await fetch(`${base}/account/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: newPassword }),
  });
  assert.equal(newPasswordLogin.status, 200);
});

test("ACC-003: reset-password rejects an invalid token generically", async () => {
  const response = await fetch(`${base}/account/auth/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "not-a-real-token", newPassword: "some-new-password-value" }),
  });
  assert.equal(response.status, 400);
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

// Regression: buildCustomerAccountPayload (accountService.js) hardcoded
// avatarUrl: null unconditionally, never resolving the customer's actual
// UserProfile.avatarKey — every login and every /me call showed no avatar
// regardless of whether one was set, even though GET /api/profile (a
// different code path, profileService.js) resolved it correctly. Found via
// a real A2 avatar-isolation smoke test against staging, not a code review.
test("login and /me resolve the customer's actual avatarUrl, not a hardcoded null", async () => {
  const email = `customer-${randomUUID()}@example.com`;
  await register({ email, password: PASSWORD, displayName: "Avatar Owner" });
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  userIds.push(user.id);
  await prisma.userProfile.update({
    where: { userId: user.id },
    data: { avatarKey: "user-content/avatars/regression-test.webp" },
  });

  const login = await fetch(`${base}/account/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const loginBody = await login.json();
  assert.ok(loginBody.user.avatarUrl, "login response must resolve a real avatarUrl");

  const auth = cookiesFrom(login);
  const me = await fetch(`${base}/account/auth/me`, { headers: { Cookie: auth.header } });
  const meBody = await me.json();
  assert.ok(meBody.user.avatarUrl, "/me response must resolve a real avatarUrl");
});
