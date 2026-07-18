const USER_AGENT_MAX_LENGTH = 200;

export function serializeProfileSession(session, currentSessionId) {
  return {
    id: session.id,
    isCurrent: session.id === currentSessionId,
    createdAt: session.createdAt,
    lastUsedAt: session.lastUsedAt,
    expiresAt: session.expiresAt,
    userAgent: describeUserAgent(session.userAgent),
    ipAddress: session.ipAddress ?? null,
  };
}

function describeUserAgent(value) {
  if (typeof value !== "string") return null;
  const bounded = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return bounded ? bounded.slice(0, USER_AGENT_MAX_LENGTH) : null;
}
