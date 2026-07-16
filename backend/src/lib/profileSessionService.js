import { ApiError } from "../middleware/errors.js";
import { serializeProfileSession } from "./profileSessionSerializer.js";

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const SESSION_SELECT = {
  id: true,
  createdAt: true,
  lastUsedAt: true,
  expiresAt: true,
  userAgent: true,
  ipAddress: true,
};

export function parseSessionPagination(query) {
  const keys = Object.keys(query);
  if (keys.some((key) => key !== "limit" && key !== "offset")) {
    throw new ApiError(400, "Invalid session pagination");
  }
  return {
    limit: parseDecimal(query.limit, "limit", DEFAULT_LIMIT, { minimum: 1, maximum: MAX_LIMIT }),
    offset: parseDecimal(query.offset, "offset", 0, { minimum: 0 }),
  };
}

export async function listOwnedSessions(userId, currentSessionId, pagination, client) {
  const where = {
    userId,
    revokedAt: null,
    expiresAt: { gt: new Date() },
  };
  const [sessions, total] = await client.$transaction([
    client.session.findMany({
      where,
      select: SESSION_SELECT,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: pagination.limit,
      skip: pagination.offset,
    }),
    client.session.count({ where }),
  ]);
  return {
    data: sessions.map((session) => serializeProfileSession(session, currentSessionId)),
    pagination: { ...pagination, total },
  };
}

export async function revokeOwnedSession(userId, sessionId, client) {
  const session = await client.session.findFirst({
    where: { id: sessionId, userId },
    select: { id: true, revokedAt: true },
  });
  if (!session) throw new ApiError(404, "Session not found");
  if (session.revokedAt) return;
  await client.session.updateMany({
    where: { id: sessionId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeOtherSessions(userId, currentSessionId, client) {
  await client.session.updateMany({
    where: { userId, id: { not: currentSessionId }, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

function parseDecimal(value, field, fallback, { minimum, maximum = Number.MAX_SAFE_INTEGER }) {
  if (value == null) return fallback;
  if (typeof value !== "string" || !/^(0|[1-9]\d*)$/.test(value)) {
    throw new ApiError(400, "Invalid session pagination", { [field]: "Must be a decimal integer" });
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new ApiError(400, "Invalid session pagination", {
      [field]: `Must be between ${minimum} and ${maximum}`,
    });
  }
  return parsed;
}
