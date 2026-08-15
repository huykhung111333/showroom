import assert from "node:assert/strict";
import test from "node:test";
import { createWarmupPoseSequence, nextBrowserFrame, runIncrementalWarmupTasks } from "../src/showroom-v2/incrementalWarmup.js";

const home = { position: [0, 1, 0], target: [0, 1, -1] };
const stop = { position: [2, 1, 0], target: [2, 1, -1] };

test("warm-up pose sequence is capped and returns home", () => {
  const sequence = createWarmupPoseSequence(home, [stop, stop, stop], { maxExtraPoses: 1, sweepSubsteps: 2 });
  assert.equal(sequence.length, 4);
  assert.deepEqual(sequence.at(-1), home);
});

test("warm-up tasks yield between GPU renders and honor cancellation", async () => {
  const rendered = [];
  let yields = 0;
  const signal = { aborted: false };
  await runIncrementalWarmupTasks([1, 2, 3], {
    signal,
    runTask(task) {
      rendered.push(task);
      if (task === 2) signal.aborted = true;
    },
    async yieldTask() { yields += 1; },
  });
  assert.deepEqual(rendered, [1, 2]);
  assert.equal(yields, 1);
});

test("browser-frame yield remains bounded when requestAnimationFrame never fires", async (t) => {
  const original = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 42;
  t.after(() => { globalThis.requestAnimationFrame = original; });
  const startedAt = Date.now();
  await nextBrowserFrame();
  assert.ok(Date.now() - startedAt >= 90 && Date.now() - startedAt < 500);
});
