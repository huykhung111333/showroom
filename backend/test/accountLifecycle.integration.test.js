import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";

process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
process.env.ACCOUNT_PROFILE_ENABLED = "true";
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
  await prisma.contentReport.deleteMany({ where: { reporterUserId: { in: userIds } } });
  await prisma.productReview.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.showroomComment.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.accountToken.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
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

async function createLoggedInCustomer({ email = `lifecycle-${randomUUID()}@example.com`, password = PASSWORD } = {}) {
  const user = await prisma.user.create({
    data: {
      email,
      displayName: "Lifecycle Test",
      passwordHash: bcrypt.hashSync(password, 12),
      accountType: "CUSTOMER",
      profile: { create: {} },
    },
  });
  userIds.push(user.id);
  const login = await fetch(`${base}/account/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(login.status, 200);
  return { user, auth: cookiesFrom(login) };
}

test("ACC-004: GET /api/profile/export returns the account's own data, not security internals", async () => {
  const { user, auth } = await createLoggedInCustomer();
  await prisma.productFavorite.deleteMany({ where: { userId: user.id } });
  const product = await prisma.product.findFirstOrThrow({ where: { status: "PUBLISHED" }, select: { id: true } });
  await prisma.productFavorite.create({ data: { userId: user.id, productId: product.id } });
  const review = await prisma.productReview.create({
    data: { userId: user.id, productId: product.id, rating: 5, body: "Exported Community review" },
  });

  const response = await fetch(`${base}/profile/export`, { headers: { Cookie: auth.header } });
  assert.equal(response.status, 200);
  const body = await response.json();

  assert.equal(body.account.id, user.id);
  assert.equal(body.account.email, user.email);
  assert.equal(body.favorites.products.some((entry) => entry.productId === product.id), true);
  assert.deepEqual(body.community.productReviews, [
    {
      id: review.id,
      productId: product.id,
      rating: 5,
      body: "Exported Community review",
      status: "PUBLISHED",
      moderationReason: null,
      createdAt: body.community.productReviews[0].createdAt,
      updatedAt: body.community.productReviews[0].updatedAt,
    },
  ]);
  assert.equal("passwordHash" in body.account, false);
  assert.doesNotMatch(JSON.stringify(body), /passwordHash|tokenHash/i);
});

test("ACC-004: POST /api/profile/close requires the current password", async () => {
  const { auth } = await createLoggedInCustomer();
  const response = await fetch(`${base}/profile/close`, {
    method: "POST",
    headers: { Cookie: auth.header, "X-CSRF-Token": auth.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword: "the-wrong-password-value" }),
  });
  assert.equal(response.status, 401);
});

test("ACC-004: closure anonymizes the account, purges personal data, revokes sessions, and keeps the audit trail", async () => {
  const email = `lifecycle-${randomUUID()}@example.com`;
  const { user, auth } = await createLoggedInCustomer({ email });
  const product = await prisma.product.findFirstOrThrow({ where: { status: "PUBLISHED" }, select: { id: true } });
  await prisma.productFavorite.deleteMany({ where: { userId: user.id } });
  await prisma.productFavorite.create({ data: { userId: user.id, productId: product.id } });
  await prisma.productViewHistory.create({ data: { userId: user.id, productId: product.id } });
  const review = await prisma.productReview.create({
    data: { userId: user.id, productId: product.id, rating: 4, body: "Delete this review on closure" },
  });
  const report = await prisma.contentReport.create({
    data: { reporterUserId: user.id, targetType: "PRODUCT_REVIEW", targetId: review.id, reason: "OTHER" },
  });

  const close = await fetch(`${base}/profile/close`, {
    method: "POST",
    headers: { Cookie: auth.header, "X-CSRF-Token": auth.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword: PASSWORD }),
  });
  assert.equal(close.status, 204);

  const closed = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.notEqual(closed.email, email, "email must be anonymized, freeing it for reuse");
  assert.equal(closed.status, "DISABLED");
  assert.equal(closed.displayName, "Closed account");

  const [favorites, history, closedReview, retainedReport] = await Promise.all([
    prisma.productFavorite.count({ where: { userId: user.id } }),
    prisma.productViewHistory.count({ where: { userId: user.id } }),
    prisma.productReview.findUniqueOrThrow({ where: { id: review.id } }),
    prisma.contentReport.findUniqueOrThrow({ where: { id: report.id } }),
  ]);
  assert.equal(favorites, 0, "favorites must be purged on closure");
  assert.equal(history, 0, "view history must be purged on closure");
  assert.equal(closedReview.status, "DELETED_BY_AUTHOR");
  assert.equal(closedReview.body, "");
  assert.equal(closedReview.rating, null);
  assert.equal(retainedReport.id, report.id, "reports must outlive account closure for retention");

  const activeSessions = await prisma.session.count({ where: { userId: user.id, revokedAt: null } });
  assert.equal(activeSessions, 0, "every session must be revoked, including the one used to close the account");

  const me = await fetch(`${base}/account/auth/me`, { headers: { Cookie: auth.header } });
  assert.equal(me.status, 401);

  const auditEvents = await prisma.auditEvent.findMany({ where: { action: "auth.close_account", targetId: user.id } });
  assert.equal(auditEvents.length, 1);
  assert.equal(auditEvents[0].actorEmail, email, "the audit trail keeps the pre-anonymization email as a point-in-time snapshot");

  // The now-freed email can be used to register a new, unrelated account.
  const reRegistered = await prisma.user.count({ where: { email } });
  assert.equal(reRegistered, 0);

  const reCloseAttempt = await fetch(`${base}/profile/close`, {
    method: "POST",
    headers: { Cookie: auth.header, "X-CSRF-Token": auth.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword: PASSWORD }),
  });
  assert.equal(reCloseAttempt.status, 401, "the revoked session can no longer authenticate a second close attempt");
});

test("ACC-004: closing an account does not delete the favorited product itself", async () => {
  const { user, auth } = await createLoggedInCustomer();
  const product = await prisma.product.findFirstOrThrow({ where: { status: "PUBLISHED" }, select: { id: true } });
  await prisma.productFavorite.deleteMany({ where: { userId: user.id } });
  await prisma.productFavorite.create({ data: { userId: user.id, productId: product.id } });

  await fetch(`${base}/profile/close`, {
    method: "POST",
    headers: { Cookie: auth.header, "X-CSRF-Token": auth.csrf, "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword: PASSWORD }),
  });

  const stillExists = await prisma.product.findUnique({ where: { id: product.id } });
  assert.ok(stillExists, "shared/referenced content must survive one account's closure");
});
