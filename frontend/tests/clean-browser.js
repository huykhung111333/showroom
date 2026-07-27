import { expect, test as base } from "@playwright/test";

// Keep this list empty unless a third-party warning is both unavoidable and
// identified by an exact full message. Application errors and React warnings
// must never be added here.
export const ALLOWED_CONSOLE_ERROR_MESSAGES = Object.freeze([]);

export function observeBrowserFailures(page, expectations = {}) {
  const expected = Array.isArray(expectations)
    ? { apiFailures: expectations, consoleErrors: [], pageErrors: [] }
    : expectations;
  expected.apiFailures ??= [];
  expected.consoleErrors ??= [];
  expected.pageErrors ??= [];
  const failures = [];
  const onConsole = (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (!consumeExact(expected.consoleErrors, text) && !ALLOWED_CONSOLE_ERROR_MESSAGES.includes(text)) {
      failures.push(`console.error: ${text}`);
    }
  };
  const onPageError = (error) => {
    const message = error?.message ?? String(error);
    if (!consumeExact(expected.pageErrors, message)) failures.push(`pageerror: ${message}`);
  };
  const onResponse = (response) => {
    if (!isCoreApi5xx(response)) return;
    const request = response.request();
    const observed = {
      method: request.method(),
      pathname: new URL(response.url()).pathname,
      status: response.status(),
    };
    const expectedIndex = expected.apiFailures.findIndex((candidate) => exactApiFailure(candidate, observed));
    if (expectedIndex >= 0) {
      expected.apiFailures.splice(expectedIndex, 1);
    } else {
      failures.push(`core API 5xx: ${observed.method} ${observed.pathname} returned ${observed.status}`);
    }
  };

  page.on("console", onConsole);
  page.on("pageerror", onPageError);
  page.on("response", onResponse);

  return {
    failures,
    unobserved() {
      return [
        ...expected.consoleErrors.map((message) => `expected console.error was not observed: ${message}`),
        ...expected.pageErrors.map((message) => `expected pageerror was not observed: ${message}`),
        ...expected.apiFailures.map((failure) => (
          `expected core API 5xx was not observed: ${failure.method} ${failure.pathname} returned ${failure.status}`
        )),
      ];
    },
    dispose() {
      page.off("console", onConsole);
      page.off("pageerror", onPageError);
      page.off("response", onResponse);
    },
  };
}

function consumeExact(expectedMessages, observed) {
  const index = expectedMessages.indexOf(observed);
  if (index < 0) return false;
  expectedMessages.splice(index, 1);
  return true;
}

export function isCoreApi5xx(response) {
  if (response.status() < 500 || response.status() > 599) return false;
  try {
    return new URL(response.url()).pathname.startsWith("/api/");
  } catch {
    return false;
  }
}

function exactApiFailure(expected, observed) {
  return expected?.method === observed.method
    && expected?.pathname === observed.pathname
    && expected?.status === observed.status;
}

export const test = base.extend({
  browserFailureExpectations: async ({ browserName }, run) => {
    void browserName;
    await run({ apiFailures: [], consoleErrors: [], pageErrors: [] });
  },
  expectCoreApiFailure: async ({ browserFailureExpectations }, run) => {
    await run((expected) => {
      if (
        !expected
        || typeof expected.method !== "string"
        || typeof expected.pathname !== "string"
        || !Number.isInteger(expected.status)
      ) {
        throw new Error("Expected an exact { method, pathname, status } core API failure");
      }
      browserFailureExpectations.apiFailures.push(Object.freeze({ ...expected }));
    });
  },
  expectConsoleError: async ({ browserFailureExpectations }, run) => {
    await run((message) => registerExactMessage(browserFailureExpectations.consoleErrors, message, "console.error"));
  },
  expectPageError: async ({ browserFailureExpectations }, run) => {
    await run((message) => registerExactMessage(browserFailureExpectations.pageErrors, message, "pageerror"));
  },
  cleanBrowser: [async ({ page, browserFailureExpectations }, run) => {
    const observer = observeBrowserFailures(page, browserFailureExpectations);
    try {
      await run();
    } finally {
      observer.dispose();
      expect(
        [...observer.failures, ...observer.unobserved()],
        "unexpected or missing browser runtime failures",
      ).toEqual([]);
    }
  }, { auto: true }],
});

function registerExactMessage(collection, message, label) {
  if (typeof message !== "string" || message.length === 0) {
    throw new Error(`Expected an exact non-empty ${label} message`);
  }
  collection.push(message);
}

export { expect };
