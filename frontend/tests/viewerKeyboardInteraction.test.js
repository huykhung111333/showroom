import assert from "node:assert/strict";
import test from "node:test";
import { shouldActivateViewerTarget } from "../src/showroom-v2/viewerKeyboardInteraction.js";

const plainTarget = { closest: () => null };

test("E and Enter activate the currently acquired product target", () => {
  assert.equal(shouldActivateViewerTarget({ code: "KeyE", key: "e", target: plainTarget }, { hasTarget: true }), true);
  assert.equal(shouldActivateViewerTarget({ code: "Enter", key: "Enter", target: plainTarget }, { hasTarget: true }), true);
});

test("viewer activation shortcut requires a target and an unobstructed viewer", () => {
  assert.equal(shouldActivateViewerTarget({ code: "KeyE", key: "e", target: plainTarget }, { hasTarget: false }), false);
  assert.equal(shouldActivateViewerTarget({ code: "KeyE", key: "e", target: plainTarget }, { hasTarget: true, modalOpen: true }), false);
  assert.equal(shouldActivateViewerTarget({ code: "KeyE", key: "e", repeat: true, target: plainTarget }, { hasTarget: true }), false);
});

test("viewer shortcut never steals keys from editable or nested dialog content", () => {
  const editable = { closest: (selector) => selector.includes("input") ? {} : null };
  const dialog = { closest: (selector) => selector.includes("dialog") ? {} : null };
  assert.equal(shouldActivateViewerTarget({ code: "Enter", key: "Enter", target: editable }, { hasTarget: true }), false);
  assert.equal(shouldActivateViewerTarget({ code: "KeyE", key: "e", target: dialog }, { hasTarget: true }), false);
});

test("viewer shortcut ignores modified and already-consumed events", () => {
  assert.equal(shouldActivateViewerTarget({ code: "KeyE", key: "e", altKey: true, target: plainTarget }, { hasTarget: true }), false);
  assert.equal(shouldActivateViewerTarget({ code: "KeyE", key: "e", ctrlKey: true, target: plainTarget }, { hasTarget: true }), false);
  assert.equal(shouldActivateViewerTarget({ code: "KeyE", key: "e", defaultPrevented: true, target: plainTarget }, { hasTarget: true }), false);
});
