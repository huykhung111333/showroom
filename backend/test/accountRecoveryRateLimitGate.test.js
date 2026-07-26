import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

// Regression test for a real bug found manually (NODE_ENV=test bypasses rate
// limiting entirely via each limiter's `skip`, so it never reached the
// keyGenerator — this file intentionally runs with rate limiting ACTIVE, like
// healthProbeGate.test.js, to actually exercise it). The bug: /forgot-password
// and /resend-verification put their rate limiters (whose keyGenerator reads
// req.validatedBody.email) BEFORE validateBody() in the middleware chain, so
// every real (non-test-env) request 500'd with "Cannot read properties of
// undefined (reading 'email')" before validateBody ever ran.
process.env.NODE_ENV = "production";
process.env.CUSTOMER_REGISTRATION_ENABLED = "true";

const { shutdownServer, startServer } = await import("../src/server.js");

let server;
let base;

before(async () => {
  server = startServer(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://localhost:${server.address().port}/api`;
});

after(async () => {
  await shutdownServer(server);
});

test("POST /account/auth/resend-verification does not 500 when rate limiting is active", async () => {
  const response = await fetch(`${base}/account/auth/resend-verification`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `unknown-${randomUUID()}@example.com` }),
  });
  assert.equal(response.status, 202);
});

test("POST /account/auth/forgot-password does not 500 when rate limiting is active", async () => {
  const response = await fetch(`${base}/account/auth/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: `unknown-${randomUUID()}@example.com` }),
  });
  assert.equal(response.status, 202);
});
