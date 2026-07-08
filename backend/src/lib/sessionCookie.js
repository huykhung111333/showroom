import { SESSION_COOKIE_NAME } from "./sessionService.js";

export { SESSION_COOKIE_NAME };

const DAY_MS = 86_400_000;
export const SESSION_TTL_MS = DAY_MS; // fixed 24h for MVP
export const REMEMBER_ME_TTL_MS = 7 * DAY_MS;

export function sessionCookieMaxAgeMs(rememberMe) {
  return rememberMe ? REMEMBER_ME_TTL_MS : SESSION_TTL_MS;
}

/**
 * Build cookie options for the session cookie. Attributes are env-driven so a
 * single code path serves both the cross-site demo (SameSite=None; Secure) and
 * a future same-site VPS (SameSite=Lax). SameSite=None always forces Secure.
 *
 * @param {{ maxAgeMs?: number }} [opts]
 */
export function buildSessionCookieOptions({ maxAgeMs } = {}) {
  const sameSite = (process.env.SESSION_COOKIE_SAMESITE || "lax").toLowerCase();
  const secureEnv = process.env.SESSION_COOKIE_SECURE;
  const secure =
    sameSite === "none"
      ? true
      : secureEnv != null
        ? secureEnv === "true"
        : process.env.NODE_ENV === "production";

  const options = {
    httpOnly: true,
    sameSite,
    secure,
    path: "/",
  };
  const domain = process.env.SESSION_COOKIE_DOMAIN;
  if (domain) options.domain = domain;
  if (maxAgeMs != null) options.maxAge = maxAgeMs;
  return options;
}
