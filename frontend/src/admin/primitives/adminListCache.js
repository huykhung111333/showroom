const responses = new Map();
const MAX_RESPONSES = 40;

function toCacheKey({ scope, list, search }) {
  return `${scope ?? "anonymous"}:${list}:${search ?? ""}`;
}

function toCachePrefix({ scope, list }) {
  return `${scope ?? "anonymous"}:${list}:`;
}

export function readAdminListCache({ scope, list, search }) {
  return responses.get(toCacheKey({ scope, list, search })) ?? null;
}

export function writeAdminListCache({ scope, list, search, value }) {
  const key = toCacheKey({ scope, list, search });
  responses.delete(key);
  responses.set(key, value);

  if (responses.size > MAX_RESPONSES) {
    responses.delete(responses.keys().next().value);
  }
}

// A successful mutation can make every filtered variant of a resource stale
// (for example, a status update moves a record between two cached filters).
// Drop only that resource's scoped entries; the next visit revalidates safely.
export function invalidateAdminListCache({ scope, list }) {
  const prefix = toCachePrefix({ scope, list });
  for (const key of responses.keys()) {
    if (key.startsWith(prefix)) responses.delete(key);
  }
}

export function clearAdminListCache() {
  responses.clear();
}
