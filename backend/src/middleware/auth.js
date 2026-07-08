import jwt from "jsonwebtoken";
import { ApiError } from "./errors.js";
import { resolveSessionActor, SESSION_COOKIE_NAME } from "../lib/sessionService.js";
import { legacySystemActor } from "../lib/authz.js";

// Legacy Bearer/env-admin auth predates real user accounts; treat it as a full
// system admin so authorization guards work while dual-auth is in effect.
function grantLegacyActor(req, identity) {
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

async function verifyAdminAuth(req, res, next) {
  // 0. Session cookie (new primary path). Kept alongside the legacy Bearer
  //    path so both work through at least one deploy cycle (dual-auth).
  const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (sessionToken) {
    try {
      const actor = await resolveSessionActor(sessionToken);
      if (actor) {
        req.actor = actor;
        req.adminActor = actor.email; // keep audit attribution working
        return next();
      }
    } catch (error) {
      return next(error);
    }
  }

  // 1. JWT Bearer token (legacy — works in all environments)
  const authHeader = req.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7);
    if (process.env.NODE_ENV === "test" && token === process.env.ADMIN_API_KEY) {
      grantLegacyActor(req, "admin-api-key");
      return next();
    }
    const secret = process.env.JWT_SECRET;
    if (!secret) return next(new ApiError(500, "JWT_SECRET is not configured"));
    try {
      const payload = jwt.verify(token, secret);
      grantLegacyActor(req, payload.username ?? "jwt-admin");
      return next();
    } catch {
      return next(new ApiError(401, "Invalid or expired token"));
    }
  }

  // 2. Legacy x-admin-api-key — only in test mode (NODE_ENV=test)
  if (process.env.NODE_ENV === "test") {
    const expectedApiKey = process.env.ADMIN_API_KEY;
    const providedApiKey = req.get("x-admin-api-key");
    if (expectedApiKey && providedApiKey === expectedApiKey) {
      grantLegacyActor(req, "admin-api-key");
      return next();
    }
  }

  return next(new ApiError(401, "Unauthorized"));
}
