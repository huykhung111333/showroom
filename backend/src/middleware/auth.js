import jwt from "jsonwebtoken";
import { ApiError } from "./errors.js";

export function requireAdminApiKey(req, res, next) {
  if (!["POST", "PATCH", "DELETE"].includes(req.method)) {
    return next();
  }
  return verifyAdminAuth(req, res, next);
}

export function requireAdminApiKeyForAllMethods(req, res, next) {
  return verifyAdminAuth(req, res, next);
}

function verifyAdminAuth(req, res, next) {
  // 1. JWT Bearer token (primary — works in all environments)
  const authHeader = req.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7);
    if (process.env.NODE_ENV === "test" && token === process.env.ADMIN_API_KEY) {
      req.adminActor = "admin-api-key";
      return next();
    }
    const secret = process.env.JWT_SECRET;
    if (!secret) return next(new ApiError(500, "JWT_SECRET is not configured"));
    try {
      const payload = jwt.verify(token, secret);
      req.adminActor = payload.username ?? "jwt-admin";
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
      req.adminActor = "admin-api-key";
      return next();
    }
  }

  return next(new ApiError(401, "Unauthorized"));
}
