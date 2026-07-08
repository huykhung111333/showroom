import { createHash, randomBytes } from "node:crypto";

/**
 * Session tokens are opaque random strings handed to the client (in an
 * httpOnly cookie). Only the SHA-256 hash is stored in the DB so a database
 * leak cannot be replayed as a live session, and sessions stay revocable.
 */
export function generateSessionToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashSessionToken(token) };
}

/** Compute the stored hash for a raw session token. */
export function hashSessionToken(token) {
  return createHash("sha256").update(token).digest("hex");
}
