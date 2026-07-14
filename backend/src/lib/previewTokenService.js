import { randomUUID } from "node:crypto";
import { logger } from "./logger.js";

// Draft preview tokens are opaque, unguessable, and time-bounded. This module
// is the single source of truth for minting them and for deciding whether one
// is still valid, so Product and Showroom share identical semantics.
//
// Never log a raw preview token: it is a bearer credential for an unpublished
// draft. Callers pass tokens around, but audit metadata and application logs
// must only ever record the *fact* of a rotation, not the value.

const DEFAULT_TTL_DAYS = 7;
const MIN_TTL_DAYS = 1;
const MAX_TTL_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Parse PREVIEW_TOKEN_TTL_DAYS strictly. A missing/blank/malformed value falls
 * back to the default (never an accidental 0/negative/infinite TTL); a valid
 * value is clamped to [MIN_TTL_DAYS, MAX_TTL_DAYS].
 */
export function resolvePreviewTokenTtlDays(raw = process.env.PREVIEW_TOKEN_TTL_DAYS) {
  if (raw == null) return DEFAULT_TTL_DAYS;
  const str = String(raw).trim();
  if (str === "") return DEFAULT_TTL_DAYS;
  // Strict: the WHOLE string must be a base-10 integer. Number.parseInt is too
  // lenient — it would read "7days" as 7, "1.5" as 1, "1e2" as 1. Reject any
  // non-integer input outright and fall back to the default.
  if (!/^\d+$/.test(str)) {
    logger.warn(
      { configured: str, fallbackDays: DEFAULT_TTL_DAYS },
      "Invalid PREVIEW_TOKEN_TTL_DAYS (not an integer); falling back to default",
    );
    return DEFAULT_TTL_DAYS;
  }
  const parsed = Number.parseInt(str, 10);
  if (parsed < MIN_TTL_DAYS) {
    logger.warn(
      { configured: str, fallbackDays: DEFAULT_TTL_DAYS },
      "Invalid PREVIEW_TOKEN_TTL_DAYS (below minimum); falling back to default",
    );
    return DEFAULT_TTL_DAYS;
  }
  return Math.min(parsed, MAX_TTL_DAYS);
}

export const PREVIEW_TOKEN_TTL_DAYS = resolvePreviewTokenTtlDays();

/**
 * Fresh token + expiry for a new draft or a rotation. Spread into a Prisma
 * `create`/`update` data object: `{ ...createPreviewToken(), ... }`.
 */
export function createPreviewToken(now = new Date(), ttlDays = PREVIEW_TOKEN_TTL_DAYS) {
  return {
    previewToken: randomUUID(),
    previewTokenExpiresAt: new Date(now.getTime() + ttlDays * DAY_MS),
  };
}

/**
 * Fail-closed validity check. A null/absent expiry is treated as EXPIRED:
 * every creation path sets an expiry and the backfill migration rotates legacy
 * null-expiry tokens, so a null here means "not a valid, bounded token".
 */
export function isPreviewTokenExpired(expiresAt, now = new Date()) {
  if (!expiresAt) return true;
  return new Date(expiresAt).getTime() <= now.getTime();
}

/**
 * Rotate a draft's preview token: mint a new value + expiry, invalidating the
 * old link. `delegate` is a Prisma model delegate (productDraft/showroomDraft)
 * on the current client/transaction; `where` targets the draft row. Returns the
 * updated draft. The raw token is in the return value for the caller's response
 * only — it must not be logged/audited.
 */
export async function rotatePreviewToken(delegate, where) {
  return delegate.update({ where, data: createPreviewToken() });
}
