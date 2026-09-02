import pino from "pino";
import pinoHttp from "pino-http";
import { logger } from "../lib/logger.js";

const REDACTED = "[REDACTED]";

// Preview URLs (`?preview=<token>`) carry live, unexpired draft/showroom
// tokens (see productRoutes.js, showroomRoutes.js) — the default req
// serializer logs the full URL including query string, which would leak
// them into every log line otherwise.
const SENSITIVE_QUERY_PARAMS = new Set(["preview", "token", "code", "state"]);

function sanitizeUrl(rawUrl) {
  if (!rawUrl || !rawUrl.includes("?")) {
    return rawUrl;
  }

  const [path, query] = rawUrl.split("?");
  const params = new URLSearchParams(query);
  let redactedAny = false;

  for (const key of params.keys()) {
    if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
      params.set(key, REDACTED);
      redactedAny = true;
    }
  }

  return redactedAny ? `${path}?${params.toString()}` : rawUrl;
}

// pino's stdSerializers.req also copies req.query verbatim onto the
// serialized object (Fastify-style compat) when it's present — sanitizing
// the url string alone isn't enough, this field carries the same token.
function redactQuery(query) {
  if (!query || typeof query !== "object") {
    return query;
  }

  const redacted = { ...query };
  for (const key of Object.keys(redacted)) {
    if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
      redacted[key] = REDACTED;
    }
  }
  return redacted;
}

export const requestLogger = pinoHttp({
  logger,
  genReqId: (req) => req.requestId,
  redact: {
    paths: [
      "req.headers.cookie",
      "req.headers.authorization",
      'req.headers["x-csrf-token"]',
      'req.headers["x-admin-api-key"]',
      'res.headers["set-cookie"]',
    ],
    censor: REDACTED,
  },
  serializers: {
    req(req) {
      const serialized = pino.stdSerializers.req(req);
      serialized.url = sanitizeUrl(serialized.url);
      if (serialized.query) {
        serialized.query = redactQuery(serialized.query);
      }
      return serialized;
    },
  },
  customLogLevel(req, res, err) {
    if (err || res.statusCode >= 500) {
      return "error";
    }
    if (res.statusCode >= 400) {
      return "warn";
    }
    return "info";
  },
});
