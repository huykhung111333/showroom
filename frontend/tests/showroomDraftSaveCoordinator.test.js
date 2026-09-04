import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

import { createSingleFlightSaveCoordinator } from "../src/admin/showroom-editor/draftSaveCoordinator.js";

function deferred() {
  let resolve;
  const promise = new Promise((nextResolve) => { resolve = nextResolve; });
  return { promise, resolve };
}

describe("showroom draft save coordinator", () => {
  it("waits for an in-flight autosave before running a later explicit save", async () => {
    const firstSave = deferred();
    const modes = [];
    const requestSave = createSingleFlightSaveCoordinator({
      saveOnce: async ({ auto }) => {
        modes.push(auto);
        if (modes.length === 1) await firstSave.promise;
        return { status: "saved", needsFollowUp: false };
      },
    });

    const autosave = requestSave({ auto: true });
    const explicitSave = requestSave({ auto: false });
    firstSave.resolve();

    assert.equal((await autosave).status, "saved");
    assert.equal((await explicitSave).status, "saved");
    assert.deepEqual(modes, [true, false]);
  });

  it("flushes a newer edit after the first request settles", async () => {
    const modes = [];
    const requestSave = createSingleFlightSaveCoordinator({
      saveOnce: async ({ auto }) => {
        modes.push(auto);
        return { status: "saved", needsFollowUp: modes.length === 1 };
      },
    });

    const result = await requestSave({ auto: false });

    assert.equal(result.status, "saved");
    assert.deepEqual(modes, [false, false]);
  });

  it("runs the queued explicit save after an autosave observes a newer edit", async () => {
    const firstSave = deferred();
    const modes = [];
    const requestSave = createSingleFlightSaveCoordinator({
      saveOnce: async ({ auto }) => {
        modes.push(auto);
        if (modes.length === 1) await firstSave.promise;
        return { status: "saved", needsFollowUp: modes.length === 1 };
      },
    });

    const autosave = requestSave({ auto: true });
    const explicitSave = requestSave({ auto: false });
    firstSave.resolve();

    assert.equal((await autosave).status, "saved");
    assert.equal((await explicitSave).status, "saved");
    assert.deepEqual(modes, [true, false]);
  });

  it("shares one request when callers do not require another flush", async () => {
    const firstSave = deferred();
    let calls = 0;
    const requestSave = createSingleFlightSaveCoordinator({
      saveOnce: async () => {
        calls += 1;
        await firstSave.promise;
        return { status: "saved", needsFollowUp: false };
      },
    });

    const first = requestSave({ auto: false });
    const second = requestSave({ auto: false });
    firstSave.resolve();

    assert.equal((await first).status, "saved");
    assert.equal((await second).status, "saved");
    assert.equal(calls, 1);
  });

  it("does not retry a failed save without a new request", async () => {
    let calls = 0;
    const requestSave = createSingleFlightSaveCoordinator({
      saveOnce: async () => {
        calls += 1;
        return { status: "conflict", needsFollowUp: true };
      },
    });

    const result = await requestSave({ auto: false });

    assert.equal(result.status, "conflict");
    assert.equal(calls, 1);
  });

  it("does not retry a session-expired save without a new request", async () => {
    let calls = 0;
    const requestSave = createSingleFlightSaveCoordinator({
      saveOnce: async () => {
        calls += 1;
        return { status: "session_expired", needsFollowUp: false };
      },
    });

    const result = await requestSave({ auto: false });

    assert.equal(result.status, "session_expired");
    assert.equal(calls, 1);
  });
});
