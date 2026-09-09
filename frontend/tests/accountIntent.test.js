import assert from "node:assert/strict";
import { it } from "node:test";

import { consumeAccountIntent, consumeAccountIntentOfKind, discardAccountIntent, readAccountIntent, saveAccountIntent } from "../src/account/accountIntent.js";

function storage() { const values = new Map(); return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) }; }

it("keeps a target-bound account intent only for its short session TTL", () => {
  const session = storage();
  assert.equal(saveAccountIntent({ kind: "comment", targetType: "SHOWROOM", targetId: "room_1", returnTo: "/showrooms/room_1", draft: { body: "hello" } }, session, 100), true);
  assert.equal(readAccountIntent(session, 200).targetId, "room_1");
  assert.equal(readAccountIntent(session, 100 + 15 * 60 * 1000 + 1), null);
});

it("rejects an unbound target and consumes an intent exactly once", () => {
  const session = storage();
  assert.equal(saveAccountIntent({ kind: "review", targetType: "PRODUCT", targetId: "bad/id", returnTo: "/products/x" }, session), false);
  saveAccountIntent({ kind: "favorite", targetType: "PRODUCT", targetId: "chair", returnTo: "/products/chair" }, session, 0);
  assert.equal(consumeAccountIntent(session, 1).kind, "favorite");
  assert.equal(consumeAccountIntent(session, 1), null);
});

it("rejects intents carrying an unsafe return path", () => {
  const session = storage();
  assert.equal(saveAccountIntent({ kind: "favorite", targetType: "PRODUCT", targetId: "chair", returnTo: "//example.com" }, session), false);
  assert.equal(saveAccountIntent({ kind: "favorite", targetType: "PRODUCT", targetId: "chair", returnTo: "/products/chair?preview=x" }, session), false);
});

it("does not consume a review or comment intent while handling a favorite", () => {
  const session = storage();
  saveAccountIntent({ kind: "review", targetType: "PRODUCT", targetId: "chair", returnTo: "/products/chair", draft: { body: "hello" } }, session, 0);
  assert.equal(consumeAccountIntentOfKind("favorite", session, 1), null);
  assert.equal(readAccountIntent(session, 1).kind, "review");
});

it("only discards the exact intent that the user cancelled", () => {
  const session = storage();
  saveAccountIntent({ kind: "favorite", targetType: "PRODUCT", targetId: "chair", returnTo: "/products/chair" }, session, 0);
  assert.equal(discardAccountIntent({ kind: "favorite", targetType: "PRODUCT", targetId: "table" }, session, 1), false);
  assert.equal(discardAccountIntent({ kind: "favorite", targetType: "PRODUCT", targetId: "chair" }, session, 1), true);
  assert.equal(readAccountIntent(session, 1), null);
});
