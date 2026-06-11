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
    const result = schema.safeParse(req.body);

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
  res.status(404).json({ message: "Route not found" });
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
  const mappedError = prismaErrors[error.code];
  const status = error.status ?? mappedError?.status ?? 500;
  const message = error.status
    ? error.message
    : mappedError?.message ?? "Internal server error";

  logError(error, status, message);

  return res.status(status).json({
    message,
    ...(error.details ? { details: error.details } : {}),
  });
}

function logError(error, status, message) {
  if ([400, 401, 404, 409].includes(status)) {
    console.warn(message);
    return;
  }

  console.error(error);
}
