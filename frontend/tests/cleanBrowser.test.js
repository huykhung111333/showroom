import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";

import {
  ALLOWED_CONSOLE_ERROR_MESSAGES,
  isCoreApi5xx,
  observeBrowserFailures,
} from "./clean-browser.js";

class FakePage extends EventEmitter {
  off(eventName, listener) {
    this.removeListener(eventName, listener);
  }
}

function response({ url = "http://localhost:4100/api/products", status = 500, method = "GET" } = {}) {
  return {
    url: () => url,
    status: () => status,
    request: () => ({ method: () => method }),
  };
}

test("observer records console.error, pageerror, and unexpected core API 5xx", () => {
  const page = new FakePage();
  const observer = observeBrowserFailures(page);

  page.emit("console", { type: () => "error", text: () => "Each child in a list should have a unique key" });
  page.emit("pageerror", new Error("application exploded"));
  page.emit("response", response());

  assert.equal(observer.failures.length, 3);
  assert.match(observer.failures[0], /unique key/);
  assert.match(observer.failures[1], /application exploded/);
  assert.match(observer.failures[2], /GET .*products.*500/);
});

test("observer ignores non-errors, non-core responses, and exact expected API failures", () => {
  const page = new FakePage();
  const observer = observeBrowserFailures(page, [
    { method: "PATCH", pathname: "/api/admin/products/chair/draft", status: 500 },
  ]);

  page.emit("console", { type: () => "warning", text: () => "third-party warning" });
  page.emit("response", response({ url: "http://localhost:4173/assets/app.js", status: 503 }));
  page.emit("response", response({
    url: "http://localhost:4100/api/admin/products/chair/draft?retry=1",
    status: 500,
    method: "PATCH",
  }));

  assert.deepEqual(observer.failures, []);
  assert.deepEqual(observer.unobserved(), []);
  assert.equal(isCoreApi5xx(response({ status: 499 })), false);
});

test("observer consumes exact expected console and page errors and reports missing expectations", () => {
  const page = new FakePage();
  const expectations = {
    apiFailures: [],
    consoleErrors: ["Failed to load resource: net::ERR_FAILED"],
    pageErrors: ["expected model failure"],
  };
  const observer = observeBrowserFailures(page, expectations);

  page.emit("console", { type: () => "error", text: () => "Failed to load resource: net::ERR_FAILED" });
  assert.deepEqual(observer.failures, []);
  assert.deepEqual(observer.unobserved(), ["expected pageerror was not observed: expected model failure"]);

  page.emit("pageerror", new Error("expected model failure"));
  assert.deepEqual(observer.unobserved(), []);
});

test("console error allowlist is exact, documented, and cannot hide React warnings", () => {
  assert.deepEqual(ALLOWED_CONSOLE_ERROR_MESSAGES, []);
  assert.equal(ALLOWED_CONSOLE_ERROR_MESSAGES.includes("Each child in a list should have a unique key"), false);
});

test("dispose removes every browser listener", () => {
  const page = new FakePage();
  const observer = observeBrowserFailures(page);
  observer.dispose();
  page.emit("pageerror", new Error("late"));
  assert.deepEqual(observer.failures, []);
});
