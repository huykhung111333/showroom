import assert from "node:assert/strict";
import { test } from "node:test";
import { errorHandler, notFoundHandler } from "../src/middleware/errors.js";

test("maps Prisma foreign key errors to 409 without logging a stack trace", async () => {
  const originalConsoleWarn = console.warn;
  const originalConsoleError = console.error;
  const warnings = [];
  const errors = [];

  console.warn = (message) => warnings.push(message);
  console.error = (message) => errors.push(message);

  try {
    const responsePayload = await new Promise((resolve) => {
      const res = {
        headersSent: false,
        statusCode: 200,
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(payload) {
          resolve({ statusCode: this.statusCode, payload });
        },
      };

      errorHandler({ code: "P2003" }, { requestId: "request-123" }, res, () => {});
    });

    assert.equal(responsePayload.statusCode, 409);
    assert.deepEqual(responsePayload.payload, {
      message: "Operation violates a related record constraint",
      requestId: "request-123",
    });
    assert.deepEqual(warnings, [
      "[request-123] Operation violates a related record constraint",
    ]);
    assert.equal(errors.length, 0);
  } finally {
    console.warn = originalConsoleWarn;
    console.error = originalConsoleError;
  }
});

test("returns request ID from the not found handler", async () => {
  const result = await new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        resolve({ statusCode: this.statusCode, payload });
      },
    };

    notFoundHandler({ requestId: "request-404" }, res);
  });

  assert.equal(result.statusCode, 404);
  assert.deepEqual(result.payload, {
    message: "Route not found",
    requestId: "request-404",
  });
});
