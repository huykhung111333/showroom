export const DEFAULT_LIST_LIMIT = 50;
export const MAX_LIST_LIMIT = 100;

export function parsePagination(query) {
  const limit = clampInteger(query.limit, DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT);
  const offset = clampInteger(query.offset, 0);

  return {
    limit,
    offset,
  };
}

export function clampInteger(value, defaultValue, max = Number.POSITIVE_INFINITY) {
  const parsedValue = Number.parseInt(value ?? "", 10);

  if (!Number.isInteger(parsedValue) || parsedValue < 0) {
    return defaultValue;
  }

  return Math.min(parsedValue, max);
}
