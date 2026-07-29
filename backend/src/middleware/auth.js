import { ApiError } from "./errors.js";
import { resolveSessionActor, SESSION_COOKIE_NAME } from "../lib/sessionService.js";
import { buildSessionCookieOptions } from "../lib/sessionCookie.js";
import { CSRF_COOKIE_NAME, buildCsrfCookieOptions } from "../lib/csrf.js";
import { legacySystemActor } from "../lib/authz.js";

// Test helper auth predates real user accounts; treat it as a full system admin
// only while NODE_ENV=test so integration tests can seed protected resources.
function grantTestHelperActor(req, identity) {
  req.adminActor = identity;
  req.actor = legacySystemActor(identity);
}

export function requireAdminApiKey(req, res, next) {
  if (!["POST", "PATCH", "DELETE"].includes(req.method)) {
    return next();
  }
  return verifyAdminAuth(req, res, next);
}

export function requireAdminApiKeyForAllMethods(req, res, next) {
  return verifyAdminAuth(req, res, next);
}

export function requireSession(req, res, next) {
  return verifySessionAuth(req, next);
}

export function requireStaff(req, res, next) {
  return verifySessionAuth(req, next, "STAFF");
}

export function requireCustomer(req, res, next) {
  return verifySessionAuth(req, next, "CUSTOMER");
}

async function verifyAdminAuth(req, res, next) {
  // Session cookie is the runtime admin auth path.
  const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (sessionToken) {
    try {
      const actor = await resolveSessionActor(sessionToken);
      if (actor) {
        if (actor.accountType !== "STAFF") {
          return next(new ApiError(403, "Forbidden"));
        }
        // A user with a temporary password must change it before touching any
        // other admin API. /api/admin/auth/* (me/logout/change-password) stays
        // reachable so the frontend can detect the status and let them out.
        if (actor.status === "PENDING_PASSWORD_CHANGE" && req.baseUrl !== "/api/admin/auth") {
          return next(new ApiError(403, "Password change required", { code: "PASSWORD_CHANGE_REQUIRED" }));
        }
        req.actor = actor;
        req.adminActor = actor.email; // keep audit attribution working
        return next();
      }
      // The browser can retain an httpOnly token after the backing session is
      // expired or revoked. Clear both cookies on the definitive 401 so the
      // next login is not mistaken for a cookie-authenticated mutation.
      res.clearCookie(SESSION_COOKIE_NAME, buildSessionCookieOptions());
      res.clearCookie(CSRF_COOKIE_NAME, buildCsrfCookieOptions());
    } catch (error) {
      return next(error);
    }
  }

  // x-admin-api-key is a test-only helper, not a staging/production auth path.
  if (process.env.NODE_ENV === "test") {
    const expectedApiKey = process.env.ADMIN_API_KEY;
    const providedApiKey = req.get("x-admin-api-key");
    if (expectedApiKey && providedApiKey === expectedApiKey) {
      grantTestHelperActor(req, "admin-api-key");
      return next();
    }
  }

  return next(new ApiError(401, "Unauthorized"));
}

async function verifySessionAuth(req, next, requiredAccountType = null) {
  const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (!sessionToken) return next(new ApiError(401, "Unauthorized"));

  try {
    const actor = await resolveSessionActor(sessionToken);
    if (!actor) return next(new ApiError(401, "Unauthorized"));
    if (requiredAccountType && actor.accountType !== requiredAccountType) {
      return next(new ApiError(403, "Forbidden"));
    }
    req.actor = actor;
    return next();
  } catch (error) {
    return next(error);
  }
}
