import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

// A broken email provider (e.g. "resend" without a verified domain, or a
// bad/missing API key) must never fail the account action itself — this
// reproduces a real bug found live: registration returned 500 for every
// real user once EMAIL_PROVIDER=resend was configured, because the "log"
// adapter (which never throws) had been masking the fact that nothing here
// tolerated a real provider throwing.
process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
process.env.NODE_ENV = "test";
process.env.EMAIL_PROVIDER = "resend";
// No RESEND_API_KEY set — every send call will throw "RESEND_API_KEY is required".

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
  if (userIds.length) await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await shutdownServer(server);
});

test("register succeeds (202) and creates the user even when the email provider throws", async () => {
  const email = `resilience-${randomUUID()}@example.com`;
  const response = await fetch(`${base}/account/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, displayName: "Resilience Test" }),
  });

  assert.equal(response.status, 202);

  const user = await prisma.user.findUnique({ where: { email } });
  assert.ok(user, "user must be created even though the verification email failed to send");
  userIds.push(user.id);
});

test("forgot-password responds generically and does not 500 when the email provider throws", async () => {
  const email = `resilience-reset-${randomUUID()}@example.com`;
  const created = await prisma.user.create({
    data: {
      email,
      displayName: "Resilience Reset",
      passwordHash: "$2a$12$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ012345",
      accountType: "CUSTOMER",
      status: "ACTIVE",
    },
  });
  userIds.push(created.id);

  const response = await fetch(`${base}/account/auth/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });

  assert.equal(response.status, 202);
});
