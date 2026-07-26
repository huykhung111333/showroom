import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";

process.env.NODE_ENV ??= "test";

const [{ default: prisma }, { consumeAccountToken, issueAccountToken }] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/accountTokenService.js"),
]);

let user;

before(async () => {
  user = await prisma.user.create({
    data: {
      email: `token-svc-${randomUUID()}@example.com`,
      displayName: "Token Service Test",
      passwordHash: "unused",
      accountType: "CUSTOMER",
    },
  });
});

after(async () => {
  await prisma.accountToken.deleteMany({ where: { userId: user.id } });
  await prisma.user.delete({ where: { id: user.id } });
});

test("issued tokens are stored hashed, not in plaintext", async () => {
  const token = await issueAccountToken(user.id, "EMAIL_VERIFICATION", 60_000);
  const rows = await prisma.accountToken.findMany({ where: { userId: user.id } });
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].tokenHash, token);
  assert.equal(rows[0].tokenHash.length, 64, "sha256 hex digest is 64 chars");
});

test("consumeAccountToken accepts a valid token exactly once", async () => {
  const token = await issueAccountToken(user.id, "EMAIL_VERIFICATION", 60_000);
  const first = await consumeAccountToken(token, "EMAIL_VERIFICATION");
  assert.equal(first, user.id);
  const replay = await consumeAccountToken(token, "EMAIL_VERIFICATION");
  assert.equal(replay, null, "a used token must not validate again");
});

test("consumeAccountToken rejects a token used for the wrong purpose", async () => {
  const token = await issueAccountToken(user.id, "EMAIL_VERIFICATION", 60_000);
  const result = await consumeAccountToken(token, "PASSWORD_RESET");
  assert.equal(result, null);
});

test("consumeAccountToken rejects an expired token", async () => {
  const token = await issueAccountToken(user.id, "PASSWORD_RESET", -1);
  const result = await consumeAccountToken(token, "PASSWORD_RESET");
  assert.equal(result, null);
});

test("consumeAccountToken rejects an unknown token", async () => {
  const result = await consumeAccountToken("this-token-was-never-issued", "EMAIL_VERIFICATION");
  assert.equal(result, null);
});

test("issuing a new token for the same purpose invalidates the previous unused one", async () => {
  const first = await issueAccountToken(user.id, "EMAIL_VERIFICATION", 60_000);
  const second = await issueAccountToken(user.id, "EMAIL_VERIFICATION", 60_000);

  const firstResult = await consumeAccountToken(first, "EMAIL_VERIFICATION");
  assert.equal(firstResult, null, "superseded token must no longer be valid");

  const secondResult = await consumeAccountToken(second, "EMAIL_VERIFICATION");
  assert.equal(secondResult, user.id);
});
