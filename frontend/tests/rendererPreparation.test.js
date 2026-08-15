import assert from "node:assert/strict";
import test from "node:test";
import { prepareRenderer } from "../src/scene-preparation/rendererPreparation.js";

test("renderer preparation uses compileAsync when supported", async () => {
  let asyncCalls = 0;
  const result = await prepareRenderer({
    gl: { compileAsync: async () => { asyncCalls += 1; } }, scene: {}, camera: {}, timeoutMs: 50,
  });
  assert.equal(result.result, "ready");
  assert.equal(asyncCalls, 1);
});

test("renderer preparation skips compileAsync when the parallel compile extension is absent", async () => {
  let asyncCalls = 0;
  let compileCalls = 0;
  const result = await prepareRenderer({
    gl: {
      compileAsync: async () => { asyncCalls += 1; },
      compile: () => { compileCalls += 1; },
      extensions: { has: () => false },
    },
    scene: {}, camera: {}, timeoutMs: 50,
  });
  assert.equal(result.result, "ready");
  assert.equal(asyncCalls, 0);
  assert.equal(compileCalls, 1);
});

test("compileAsync rejection falls back to bounded synchronous compile", async () => {
  let compileCalls = 0;
  const result = await prepareRenderer({
    gl: { compileAsync: async () => { throw new Error("unsupported"); }, compile: () => { compileCalls += 1; } },
    scene: {}, camera: {}, timeoutMs: 50,
  });
  assert.equal(result.result, "degraded");
  assert.equal(result.fallback, "compile");
  assert.equal(compileCalls, 1);
});

test("renderer preparation timeout returns degraded", async () => {
  const result = await prepareRenderer({
    gl: { compileAsync: () => new Promise(() => {}) }, scene: {}, camera: {}, timeoutMs: 5,
  });
  assert.equal(result.result, "timeout");
});
