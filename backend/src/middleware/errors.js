import { captureBackendException } from "../lib/monitoring.js";
import { logger } from "../lib/logger.js";
import { InvalidStorageKeyError, MissingStorageObjectError } from "../lib/storageErrors.js";

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export function validateBody(schema) {
  return (req, res, next) => {
    // Express 5 leaves req.body undefined when no body parser ran, whereas
    // Express 4 exposed an empty object. Preserve the established endpoint
    // contract for schemas that explicitly allow an empty object; schemas
    // with required fields still reject it.
    const result = schema.safeParse(req.body === undefined ? {} : req.body);

    if (!result.success) {
      return next(
        new ApiError(400, "Invalid request body", result.error.flatten()),
      );
    }

    req.validatedBody = result.data;
    return next();
  };
}

export function notFoundHandler(req, res) {
  res.status(404).json({ message: "Route not found", requestId: req.requestId });
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const prismaErrors = {
    P2002: { status: 409, message: "A record with this value already exists" },
    P2003: { status: 409, message: "Operation violates a related record constraint" },
    P2025: { status: 404, message: "Record not found" },
  };
  const mappedError =
    prismaErrors[error.code] ??
    (error instanceof InvalidStorageKeyError
      ? { status: 400, message: error.message }
      : error instanceof MissingStorageObjectError
        ? { status: 404, message: error.message }
        : null);
  const status = error.status ?? mappedError?.status ?? 500;
  const message = error.status
    ? error.message
    : mappedError?.message ?? "Internal server error";

  logError(error, status, message, req);
  captureBackendException(error, req, status);

  return res.status(status).json({
    message,
    requestId: req.requestId,
    ...(error.details ? { details: error.details } : {}),
  });
}

function logError(error, status, message, req) {
  const log = req.log ?? logger;
  const context = { requestId: req.requestId, status };

  if ([400, 401, 404, 409].includes(status)) {
    log.warn(context, message);
    return;
  }

  log.error({ ...context, err: error }, message);
}
