import { test } from "node:test";
import assert from "node:assert/strict";
import { waitForBackendHealth } from "../scripts/lib/waitForBackendHealth.js";

test("cold startup over ten seconds is allowed within the bounded startup budget", async () => {
  let time = 0;
  const result = await waitForBackendHealth({ url: "http://localhost", child: { exitCode: null }, now: () => time,
    sleep: async (ms) => { time += ms; }, fetchImpl: async () => ({ status: time >= 12_000 ? 200 : 503 }) });
  assert.equal(result.elapsedMs, 12_000);
});
test("unhealthy backend fails at the deadline with status evidence", async () => {
  let time = 0;
  await assert.rejects(waitForBackendHealth({ url: "http://localhost", child: { exitCode: null }, timeoutMs: 500, now: () => time,
    sleep: async (ms) => { time += ms; }, fetchImpl: async () => ({ status: 503 }) }), /elapsedMs=500, lastStatus=503/);
});
test("early process exit fails immediately", async () => {
  await assert.rejects(waitForBackendHealth({ url: "http://localhost", child: { exitCode: 1 } }), /exit=1/);
});
