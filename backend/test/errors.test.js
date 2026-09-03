import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import { errorHandler, notFoundHandler, validateBody } from "../src/middleware/errors.js";

test("maps Prisma foreign key errors to 409 without logging a stack trace", async () => {
  const warnings = [];
  const errors = [];
  const fakeLog = {
    warn: (context, message) => warnings.push({ context, message }),
    error: (context, message) => errors.push({ context, message }),
  };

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

    errorHandler(
      { code: "P2003" },
      { requestId: "request-123", log: fakeLog },
      res,
      () => {},
    );
  });

  assert.equal(responsePayload.statusCode, 409);
  assert.deepEqual(responsePayload.payload, {
    message: "Operation violates a related record constraint",
    requestId: "request-123",
  });
  assert.deepEqual(warnings, [
    {
      context: { requestId: "request-123", status: 409 },
      message: "Operation violates a related record constraint",
    },
  ]);
  assert.equal(errors.length, 0);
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

test("accepts an omitted JSON body when an endpoint schema accepts an empty object", () => {
  const req = { body: undefined };
  let nextError;
  validateBody(z.object({ version: z.number().int().optional() }).strict())(req, {}, (error) => {
    nextError = error;
  });

  assert.equal(nextError, undefined);
  assert.deepEqual(req.validatedBody, {});
});
