export function requireAdminApiKey(req, res, next) {
  if (!["POST", "PATCH", "DELETE"].includes(req.method)) {
    return next();
  }

  const expectedApiKey = process.env.ADMIN_API_KEY;
  const providedApiKey = req.get("x-admin-api-key");

  if (!expectedApiKey || providedApiKey !== expectedApiKey) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  return next();
}
