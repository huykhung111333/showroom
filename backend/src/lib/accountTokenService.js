import { createHash, randomBytes } from "node:crypto";
import prisma from "./prisma.js";

// Opaque random tokens (ACC-002, ACC-003), mirroring sessionToken.js's
// pattern: only the SHA-256 hash is ever persisted, so a database leak
// cannot be replayed as a live verification/reset link.
function generateAccountToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashAccountToken(token) };
}

function hashAccountToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Issues a fresh token for (userId, purpose), invalidating any prior
 * unconsumed token of the same purpose first — at most one live token per
 * purpose at a time, so an old emailed link stops working the moment a new
 * one is requested.
 */
export async function issueAccountToken(userId, purpose, ttlMs, client = prisma) {
  const { token, tokenHash } = generateAccountToken();
  await client.$transaction([
    client.accountToken.updateMany({
      where: { userId, purpose, usedAt: null },
      data: { usedAt: new Date() },
    }),
    client.accountToken.create({
      data: {
        userId,
        purpose,
        tokenHash,
        expiresAt: new Date(Date.now() + ttlMs),
      },
    }),
  ]);
  return token;
}

/**
 * Validates and consumes a token in one step. Returns the userId on success,
 * or null for any failure (unknown, wrong purpose, expired, already used) —
 * deliberately undifferentiated so callers cannot use the response to probe
 * which reason applied.
 */
export async function consumeAccountToken(rawToken, purpose, client = prisma) {
  if (!rawToken || typeof rawToken !== "string") return null;
  const tokenHash = hashAccountToken(rawToken);
  const record = await client.accountToken.findUnique({ where: { tokenHash } });
  if (!record || record.purpose !== purpose || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    return null;
  }
  const { count } = await client.accountToken.updateMany({
    where: { id: record.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  // count === 0 means a concurrent request already consumed it first (replay).
  return count === 1 ? record.userId : null;
}
