import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { derivePendingWorkState } from "../src/admin/showroom-editor/pendingWorkState.js";

describe("showroom editor pending-work state", () => {
  it("treats a fully saved draft as safe to leave", () => {
    assert.deepEqual(derivePendingWorkState(), {
      atRisk: false,
      canLeaveSafely: true,
      hasPendingCapture: false,
      isDirty: false,
      saving: false,
      conflicted: false,
      sessionExpired: false,
      state: "saved",
    });
  });

  it("prioritizes recovery states over a generic dirty indicator", () => {
    assert.equal(derivePendingWorkState({ isDirty: true, conflict: true }).state, "conflicted");
    assert.equal(derivePendingWorkState({ isDirty: true, sessionExpired: true }).state, "session_expired");
    assert.equal(derivePendingWorkState({ isDirty: true, hasPendingCapture: true }).state, "pending_capture");
  });

  it("guards navigation for every state that can still lose work", () => {
    for (const input of [
      { isDirty: true },
      { autosaveStatus: "saving" },
      { autosaveStatus: "error" },
      { autosaveStatus: "conflict" },
      { hasPendingCapture: true },
      { sessionExpired: true },
    ]) {
      const state = derivePendingWorkState(input);
      assert.equal(state.atRisk, true);
      assert.equal(state.canLeaveSafely, false);
    }
  });
});
