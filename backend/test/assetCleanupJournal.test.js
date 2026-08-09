import assert from "node:assert/strict";
import test from "node:test";
import {
  ASSET_CLEANUP_CANDIDATE_TYPES,
  reduceCleanupJournal,
} from "../src/lib/assetCleanupJournal.js";

test("final object cleanup cannot complete before verified quarantine and deletion", () => {
  const events = [
    "REGISTERED",
    "PRECONDITIONS_VERIFIED",
    "QUARANTINE_VERIFIED",
    "STORAGE_DELETE_VERIFIED",
    "COMPLETED",
  ].map((eventType) => ({ eventType }));

  assert.deepEqual(reduceCleanupJournal(ASSET_CLEANUP_CANDIDATE_TYPES.FINAL_OBJECT, events), {
    state: "COMPLETED",
    lastVerifiedStep: "STORAGE_DELETE_VERIFIED",
    failed: false,
  });
  assert.throws(
    () => reduceCleanupJournal(ASSET_CLEANUP_CANDIDATE_TYPES.FINAL_OBJECT, events.filter(({ eventType }) => eventType !== "QUARANTINE_VERIFIED")),
    /QUARANTINE_VERIFIED/,
  );
});

test("asset rows and staging objects follow their own exact step sequence", () => {
  assert.equal(reduceCleanupJournal("ASSET_ROW", [
    { eventType: "REGISTERED" },
    { eventType: "PRECONDITIONS_VERIFIED" },
    { eventType: "DATABASE_DELETE_VERIFIED" },
    { eventType: "COMPLETED" },
  ]).state, "COMPLETED");
  assert.equal(reduceCleanupJournal("STAGING_OBJECT", [
    { eventType: "REGISTERED" },
    { eventType: "PRECONDITIONS_VERIFIED" },
    { eventType: "STORAGE_DELETE_VERIFIED" },
    { eventType: "COMPLETED" },
  ]).state, "COMPLETED");
});

test("a failed candidate must record an explicit resume before continuing", () => {
  const failed = [
    { eventType: "REGISTERED" },
    { eventType: "PRECONDITIONS_VERIFIED" },
    { eventType: "FAILED" },
  ];
  assert.deepEqual(reduceCleanupJournal("STAGING_OBJECT", failed), {
    state: "PRECONDITIONS_VERIFIED",
    lastVerifiedStep: "PRECONDITIONS_VERIFIED",
    failed: true,
  });
  assert.throws(
    () => reduceCleanupJournal("STAGING_OBJECT", [...failed, { eventType: "STORAGE_DELETE_VERIFIED" }]),
    /RESUME_REQUESTED/,
  );
  assert.equal(reduceCleanupJournal("STAGING_OBJECT", [
    ...failed,
    { eventType: "RESUME_REQUESTED" },
    { eventType: "STORAGE_DELETE_VERIFIED" },
  ]).state, "STORAGE_DELETE_VERIFIED");
});

test("completed candidates are immutable and duplicate steps are rejected", () => {
  assert.throws(
    () => reduceCleanupJournal("ASSET_ROW", [
      { eventType: "REGISTERED" },
      { eventType: "REGISTERED" },
    ]),
    /expected PRECONDITIONS_VERIFIED/,
  );
  assert.throws(
    () => reduceCleanupJournal("ASSET_ROW", [
      { eventType: "REGISTERED" },
      { eventType: "PRECONDITIONS_VERIFIED" },
      { eventType: "DATABASE_DELETE_VERIFIED" },
      { eventType: "COMPLETED" },
      { eventType: "FAILED" },
    ]),
    /terminal/,
  );
});
