import { ApiError } from "../middleware/errors.js";
import { MAX_LIST_LIMIT } from "./pagination.js";
import { decodeCursor, encodeCursor } from "./catalogCursor.js";

const COMMON_PARAMS = new Set(["q", "sort", "limit", "offset", "cursor"]);
const PRODUCT_SORTS = new Set(["newest", "name-asc", "name-desc"]);
const SHOWROOM_SORTS = new Set([...PRODUCT_SORTS, "placements-desc"]);
const SHOWROOM_TYPES = new Set(["INFINITE_STUDIO", "BOUNDED_ROOM", "TEMPLATE"]);

// Keyset cursor pagination only works when the sort is backed by real,
// indexed columns with a unique tie-breaker. `placements-desc` orders by a
// relation-count aggregate, which Prisma can't express as a keyset WHERE —
// it keeps bounded offset pagination (see MAX_OFFSET) until that's worth a
// dedicated slice (a materialized count column, most likely).
const CURSOR_CAPABLE_SORTS = new Set(["newest", "name-asc", "name-desc"]);

// Hard ceiling on legacy/offset-mode `skip` so a crafted or very old
// deep-linked page can't force an unbounded OFFSET scan.
const MAX_OFFSET = 2000;

export function parseProductCatalogQuery(query) {
  validateKeys(query, COMMON_PARAMS);
  return buildCatalogQuery(query, PRODUCT_SORTS);
}

export function parseShowroomCatalogQuery(query) {
  validateKeys(query, new Set([...COMMON_PARAMS, "type"]));
  const type = readOptionalString(query.type, "type");
  if (type && !SHOWROOM_TYPES.has(type)) throw invalidQuery("Unsupported showroom type");
  return buildCatalogQuery(query, SHOWROOM_SORTS, type ? [{ spaceType: type }] : []);
}

// Given the last row of the current page, returns the token to request the
// next one, or null when the sort has no keyset support (see
// CURSOR_CAPABLE_SORTS) — callers always call this regardless of whether the
// *current* request used a cursor or an offset, so an offset-mode client can
// still switch to cursor mode from its second request on.
export function encodeCursorForSort(sort, item) {
  if (sort === "newest") return encodeCursor({ sort, id: item.id, value: item.publishedAt.toISOString() });
  if (sort === "name-asc" || sort === "name-desc") return encodeCursor({ sort, id: item.id, value: item.name });
  return null;
}

function buildCatalogQuery(query, allowedSorts, extraConditions = []) {
  const q = readOptionalString(query.q, "q");
  const sort = readOptionalString(query.sort, "sort") || "newest";
  if (!allowedSorts.has(sort)) throw invalidQuery("Unsupported catalog sort");

  const rawCursor = readOptionalString(query.cursor, "cursor");
  if (rawCursor && !CURSOR_CAPABLE_SORTS.has(sort)) {
    throw invalidQuery(`cursor pagination is not supported for sort "${sort}"`);
  }
  if (rawCursor && query.offset !== undefined) {
    throw invalidQuery("cursor and offset cannot be combined");
  }
  const cursor = rawCursor ? decodeCursorForSort(rawCursor, sort) : null;

  const base = {
    status: "PUBLISHED",
    ...(q ? {
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
      ],
    } : {}),
  };
  const countWhere = combineWhere(base, extraConditions);
  const where = cursor
    ? combineWhere(base, [...extraConditions, buildKeysetCondition(sort, cursor)])
    : countWhere;

  return {
    limit: readInteger(query.limit, "limit", 50, { minimum: 1, maximum: MAX_LIST_LIMIT }),
    offset: readInteger(query.offset, "offset", 0, { minimum: 0, maximum: MAX_OFFSET }),
    cursor: rawCursor || null,
    sort,
    where,
    countWhere,
    orderBy: resolveOrderBy(sort),
  };
}

function combineWhere(base, extraConditions) {
  return extraConditions.length === 0 ? base : { AND: [base, ...extraConditions] };
}

function buildKeysetCondition(sort, cursor) {
  if (sort === "newest") {
    return {
      OR: [
        { publishedAt: { lt: cursor.value } },
        { publishedAt: cursor.value, id: { gt: cursor.id } },
      ],
    };
  }
  if (sort === "name-asc") {
    return {
      OR: [
        { name: { gt: cursor.value } },
        { name: cursor.value, id: { gt: cursor.id } },
      ],
    };
  }
  // name-desc
  return {
    OR: [
      { name: { lt: cursor.value } },
      { name: cursor.value, id: { gt: cursor.id } },
    ],
  };
}

function decodeCursorForSort(raw, sort) {
  const decoded = decodeCursor(raw);
  if (!decoded || decoded.sort !== sort || typeof decoded.id !== "string" || !decoded.id) {
    throw invalidQuery("cursor is invalid or does not match the requested sort");
  }
  if (sort === "newest") {
    const value = new Date(decoded.value);
    if (Number.isNaN(value.getTime())) throw invalidQuery("cursor is invalid or does not match the requested sort");
    return { id: decoded.id, value };
  }
  if (typeof decoded.value !== "string") {
    throw invalidQuery("cursor is invalid or does not match the requested sort");
  }
  return { id: decoded.id, value: decoded.value };
}

function resolveOrderBy(sort) {
  if (sort === "name-asc") return [{ name: "asc" }, { id: "asc" }];
  if (sort === "name-desc") return [{ name: "desc" }, { id: "asc" }];
  if (sort === "placements-desc") return [{ placements: { _count: "desc" } }, { id: "asc" }];
  return [{ publishedAt: "desc" }, { id: "asc" }];
}

function validateKeys(query, allowedKeys) {
  if (Object.keys(query).some((key) => !allowedKeys.has(key))) {
    throw invalidQuery("Unsupported catalog query parameter");
  }
}

function readOptionalString(value, field) {
  if (value === undefined) return "";
  if (typeof value !== "string") throw invalidQuery(`${field} must be a string`);
  return value.trim();
}

function readInteger(value, field, fallback, { minimum, maximum = Number.POSITIVE_INFINITY }) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) throw invalidQuery(`${field} must be an integer`);
  const parsed = Number.parseInt(value, 10);
  if (parsed < minimum) throw invalidQuery(`${field} is out of range`);
  return Math.min(parsed, maximum);
}

function invalidQuery(message) {
  return new ApiError(400, message);
}
