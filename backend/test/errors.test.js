import assert from "node:assert/strict";
import { test } from "node:test";
import { errorHandler } from "../src/middleware/errors.js";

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

      errorHandler({ code: "P2003" }, {}, res, () => {});
    });

    assert.equal(responsePayload.statusCode, 409);
    assert.deepEqual(responsePayload.payload, {
      message: "Operation violates a related record constraint",
    });
    assert.deepEqual(warnings, [
      "Operation violates a related record constraint",
    ]);
    assert.equal(errors.length, 0);
  } finally {
    console.warn = originalConsoleWarn;
    console.error = originalConsoleError;
  }
});
