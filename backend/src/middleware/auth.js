import { ApiError } from "./errors.js";

export function requireAdminApiKey(req, res, next) {
  if (!["POST", "PATCH", "DELETE"].includes(req.method)) {
    return next();
  }

  return verifyAdminApiKey(req, res, next);
}

export function requireAdminApiKeyForAllMethods(req, res, next) {
  return verifyAdminApiKey(req, res, next);
}

function verifyAdminApiKey(req, res, next) {
  const expectedApiKey = process.env.ADMIN_API_KEY;
  const providedApiKey = req.get("x-admin-api-key");

  if (!expectedApiKey || providedApiKey !== expectedApiKey) {
    return next(new ApiError(401, "Unauthorized"));
  }

  req.adminActor = "admin-api-key";
  return next();
}
