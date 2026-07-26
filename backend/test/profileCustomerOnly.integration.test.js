import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";

process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
process.env.ACCOUNT_PROFILE_ENABLED = "true";
process.env.PROFILE_AVATAR_ENABLED = "true";
process.env.NODE_ENV = "test";

const [{ default: prisma }, { shutdownServer, startServer }] = await Promise.all([
  import("../src/lib/prisma.js"),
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
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userProfile.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await shutdownServer(server);
});

function cookiesFrom(response) {
  const cookies = response.headers.getSetCookie();
  const value = (name) => cookies.find((cookie) => cookie.startsWith(`${name}=`))?.match(new RegExp(`${name}=([^;]+)`))?.[1];
  return { header: `showroom_session=${value("showroom_session")}; showroom_csrf=${value("showroom_csrf")}`, csrf: value("showroom_csrf") };
}

async function loginStaff() {
  const staff = await prisma.user.create({
    data: {
      email: `profile-only-staff-${randomUUID()}@example.com`,
      displayName: "Staff",
      passwordHash: bcrypt.hashSync(PASSWORD, 10),
      systemRoles: { create: { role: "SYSTEM_EDITOR" } },
    },
  });
  userIds.push(staff.id);
  const login = await fetch(`${base}/admin/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ emailOrUsername: staff.email, password: PASSWORD }),
  });
  assert.equal(login.status, 200);
  return cookiesFrom(login);
}

// Regression: profileRoutes.js/profileSessionRoutes.js/profileAvatarRoutes.js
// were wired in server.js with `requireSession` (any authenticated session)
// instead of `requireCustomer` — a STAFF session could reach the entire
// CUSTOMER-facing /api/profile/* surface (profile, sessions, avatar upload)
// under its own account, violating "STAFF cannot access CUSTOMER surfaces"
// (ACC-001/A2). Found via a real A2 staging smoke test, not a code review.
test("A STAFF session is rejected on every /api/profile/* route (profile, sessions, avatar)", async () => {
  const staff = await loginStaff();

  const getProfile = await fetch(`${base}/profile`, { headers: { Cookie: staff.header } });
  assert.equal(getProfile.status, 403, "GET /profile");

  const getSessions = await fetch(`${base}/profile/sessions`, { headers: { Cookie: staff.header } });
  assert.equal(getSessions.status, 403, "GET /profile/sessions");

  const initiateAvatar = await fetch(`${base}/profile/avatar-uploads`, {
    method: "POST",
    headers: { Cookie: staff.header, "X-CSRF-Token": staff.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ contentType: "image/png", sizeBytes: 100 }),
  });
  assert.equal(initiateAvatar.status, 403, "POST /profile/avatar-uploads");

  const deleteAvatar = await fetch(`${base}/profile/avatar`, {
    method: "DELETE",
    headers: { Cookie: staff.header, "X-CSRF-Token": staff.csrf },
  });
  assert.equal(deleteAvatar.status, 403, "DELETE /profile/avatar");
});

test("A CUSTOMER session can still use /api/profile/* normally (not over-restricted by the fix)", async () => {
  const email = `profile-only-customer-${randomUUID()}@example.com`;
  await fetch(`${base}/account/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, displayName: "Customer" }),
  });
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  userIds.push(user.id);
  const login = await fetch(`${base}/account/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const auth = cookiesFrom(login);

  const getProfile = await fetch(`${base}/profile`, { headers: { Cookie: auth.header } });
  assert.equal(getProfile.status, 200);

  const getSessions = await fetch(`${base}/profile/sessions`, { headers: { Cookie: auth.header } });
  assert.equal(getSessions.status, 200);
});
