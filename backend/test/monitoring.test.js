import assert from "node:assert/strict";
import { test } from "node:test";
import {
  initBackendMonitoring,
  sanitizeSentryEvent,
} from "../src/lib/monitoring.js";

test("keeps backend monitoring disabled when Sentry DSN is not configured", () => {
  const previousDsn = process.env.SENTRY_DSN;
  delete process.env.SENTRY_DSN;

  try {
    assert.equal(initBackendMonitoring(), false);
  } finally {
    if (previousDsn === undefined) {
      delete process.env.SENTRY_DSN;
    } else {
      process.env.SENTRY_DSN = previousDsn;
    }
  }
});

test("redacts sensitive values before sending events to Sentry", () => {
  const sanitized = sanitizeSentryEvent({
    request: {
      headers: {
        authorization: "Bearer secret",
        "x-admin-api-key": "admin-secret",
        accept: "application/json",
      },
      data: {
        password: "password-secret",
        name: "Safe name",
      },
    },
  });

  assert.equal(sanitized.request.headers.authorization, "[Filtered]");
  assert.equal(sanitized.request.headers["x-admin-api-key"], "[Filtered]");
  assert.equal(sanitized.request.headers.accept, "application/json");
  assert.equal(sanitized.request.data.password, "[Filtered]");
  assert.equal(sanitized.request.data.name, "Safe name");
});
