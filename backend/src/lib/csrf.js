import { randomBytes } from "node:crypto";
import { ApiError } from "../middleware/errors.js";
import { SESSION_COOKIE_NAME, cookieSecurityFlags } from "./sessionCookie.js";

export const CSRF_COOKIE_NAME = process.env.CSRF_COOKIE_NAME || "showroom_csrf";
export const CSRF_HEADER_NAME = "x-csrf-token";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function generateCsrfToken() {
  return randomBytes(32).toString("base64url");
}

/**
 * CSRF cookie for double-submit validation. The SPA does NOT read this cookie
 * (it can't cross-site) — it receives the same token in the login/me response
 * body and echoes it in X-CSRF-Token. The browser sends this cookie back to the
 * backend automatically, where it is compared to the header. So it can be
 * httpOnly, and it shares the session cookie's SameSite/Secure/Domain flags.
 */
export function buildCsrfCookieOptions({ maxAgeMs } = {}) {
  const options = { httpOnly: true, ...cookieSecurityFlags() };
  if (maxAgeMs != null) options.maxAge = maxAgeMs;
  return options;
}

/**
 * Double-submit CSRF protection. Only enforced for unsafe methods when the
 * request is authenticated by the session cookie — Bearer/API-key requests
 * carry no ambient cookie and are not CSRF-exposed, so they are skipped
 * (keeps the legacy auth path and its tests working). Login carries no session
 * cookie yet, so it is naturally exempt.
 */
export function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (!req.cookies?.[SESSION_COOKIE_NAME]) return next();

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerToken = req.get(CSRF_HEADER_NAME);
  if (cookieToken && headerToken && cookieToken === headerToken) return next();

  return next(new ApiError(403, "Invalid or missing CSRF token"));
}
