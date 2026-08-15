function lerp3(from, to, amount) {
  return from.map((value, index) => value + (to[index] - value) * amount);
}

function interpolatePose(from, to, amount) {
  if (amount === 1) return to;
  return {
    position: lerp3(from.position, to.position, amount),
    target: lerp3(from.target, to.target, amount),
  };
}

export function createWarmupPoseSequence(homePose, extraPoses, {
  maxExtraPoses = 8,
  sweepSubsteps = 4,
} = {}) {
  if (!homePose || maxExtraPoses <= 0) return [];
  const selected = (Array.isArray(extraPoses) ? extraPoses : []).slice(0, maxExtraPoses);
  if (selected.length === 0) return [];
  const sequence = [];
  let previous = homePose;
  for (const pose of [...selected, homePose]) {
    for (let step = 1; step <= sweepSubsteps; step += 1) {
      sequence.push(interpolatePose(previous, pose, step / sweepSubsteps));
    }
    previous = pose;
  }
  return sequence;
}

export async function runIncrementalWarmupTasks(tasks, { runTask, yieldTask, signal } = {}) {
  for (const task of tasks) {
    if (signal?.aborted) break;
    runTask?.(task);
    if (signal?.aborted) break;
    await yieldTask?.();
  }
}

export function nextBrowserFrame() {
  return new Promise((resolve) => {
    let settled = false;
    let frameId = null;
    let timeoutId = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (frameId !== null) globalThis.cancelAnimationFrame?.(frameId);
      if (timeoutId !== null) globalThis.clearTimeout(timeoutId);
      resolve();
    };
    if (typeof globalThis.requestAnimationFrame === "function") {
      frameId = globalThis.requestAnimationFrame(finish);
      timeoutId = globalThis.setTimeout(finish, 100);
    } else {
      timeoutId = globalThis.setTimeout(finish, 0);
    }
  });
}

export async function settleWithin(promise, timeoutMs) {
  let timeoutId;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => { timeoutId = globalThis.setTimeout(() => resolve("timeout"), timeoutMs); }),
    ]);
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}
