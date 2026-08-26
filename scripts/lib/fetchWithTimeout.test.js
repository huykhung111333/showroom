import assert from "node:assert/strict";
import { test } from "node:test";

import { fetchWithTimeout } from "./fetchWithTimeout.js";

test("fetchWithTimeout aborts an unresponsive request with a bounded error", async () => {
  await assert.rejects(
    () => fetchWithTimeout(
      (_url, options) => new Promise((_, reject) => {
        options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true });
      }),
      "https://staging.example/health",
      {},
      5,
    ),
    /timed out after 5ms/,
  );
});
