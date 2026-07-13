import { ApiError } from "../middleware/errors.js";
import { MAX_LIST_LIMIT } from "./pagination.js";

const COMMON_PARAMS = new Set(["q", "sort", "limit", "offset"]);
const PRODUCT_SORTS = new Set(["newest", "name-asc", "name-desc"]);
const SHOWROOM_SORTS = new Set([...PRODUCT_SORTS, "placements-desc"]);
const SHOWROOM_TYPES = new Set(["INFINITE_STUDIO", "BOUNDED_ROOM", "TEMPLATE"]);

export function parseProductCatalogQuery(query) {
  validateKeys(query, COMMON_PARAMS);
  return buildCatalogQuery(query, PRODUCT_SORTS);
}

export function parseShowroomCatalogQuery(query) {
  validateKeys(query, new Set([...COMMON_PARAMS, "type"]));
  const result = buildCatalogQuery(query, SHOWROOM_SORTS);
  const type = readOptionalString(query.type, "type");
  if (type && !SHOWROOM_TYPES.has(type)) throw invalidQuery("Unsupported showroom type");
  if (type) result.where.spaceType = type;
  return result;
}

function buildCatalogQuery(query, allowedSorts) {
  const q = readOptionalString(query.q, "q");
  const sort = readOptionalString(query.sort, "sort") || "newest";
  if (!allowedSorts.has(sort)) throw invalidQuery("Unsupported catalog sort");

  return {
    limit: readInteger(query.limit, "limit", 50, { minimum: 1, maximum: MAX_LIST_LIMIT }),
    offset: readInteger(query.offset, "offset", 0, { minimum: 0 }),
    where: {
      status: "PUBLISHED",
      ...(q ? {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
        ],
      } : {}),
    },
    orderBy: resolveOrderBy(sort),
  };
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
