import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canPublishDirect,
  canSubmitForReview,
  findActiveReview,
  findLastResolvedReview,
} from "../src/admin/editor/publishReviewLogic.js";

describe("canPublishDirect", () => {
  it("is true when the actor has org.content.publish", () => {
    assert.equal(canPublishDirect(["org.content.write", "org.content.publish"]), true);
  });

  it("is false when the actor lacks org.content.publish (ORG_EDITOR under REQUIRE_APPROVAL)", () => {
    assert.equal(canPublishDirect(["org.content.write", "org.content.submit_publish"]), false);
  });

  it("is false for undefined/empty permissions", () => {
    assert.equal(canPublishDirect(undefined), false);
    assert.equal(canPublishDirect([]), false);
  });
});

describe("canSubmitForReview", () => {
  it("is true when the actor has org.content.submit_publish", () => {
    assert.equal(canSubmitForReview(["org.content.submit_publish"]), true);
  });

  it("is false without it", () => {
    assert.equal(canSubmitForReview(["org.content.publish"]), false);
  });
});

describe("findActiveReview", () => {
  it("returns the SUBMITTED review", () => {
    const reviews = [
      { id: "1", status: "REJECTED" },
      { id: "2", status: "SUBMITTED" },
    ];
    assert.equal(findActiveReview(reviews).id, "2");
  });

  it("returns a STALE review as active too (still blocks a new submission)", () => {
    const reviews = [{ id: "1", status: "STALE" }];
    assert.equal(findActiveReview(reviews).id, "1");
  });

  it("returns null when nothing is active", () => {
    assert.equal(findActiveReview([{ id: "1", status: "REJECTED" }]), null);
    assert.equal(findActiveReview([]), null);
    assert.equal(findActiveReview(undefined), null);
  });
});

describe("findLastResolvedReview", () => {
  it("returns the most recent REJECTED/CANCELED/PUBLISHED review", () => {
    const reviews = [
      { id: "1", status: "REJECTED" },
      { id: "2", status: "SUBMITTED" },
    ];
    // The SUBMITTED one is active, not resolved — REJECTED is still the last resolved entry.
    assert.equal(findLastResolvedReview(reviews).id, "1");
  });

  it("picks the latest among multiple resolved reviews (array order = chronological)", () => {
    const reviews = [
      { id: "1", status: "REJECTED" },
      { id: "2", status: "REJECTED" },
    ];
    assert.equal(findLastResolvedReview(reviews).id, "2");
  });

  it("returns null when there is no resolved review yet", () => {
    assert.equal(findLastResolvedReview([{ id: "1", status: "SUBMITTED" }]), null);
    assert.equal(findLastResolvedReview([]), null);
  });
});
