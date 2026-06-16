import { describe, it } from "node:test";
import assert from "node:assert/strict";

// Import the pure helper — no browser APIs needed
import { thumbnailUploadUnavailableMessage } from "../src/showroom-v2/editor/thumbnailCapability.js";

describe("thumbnailUploadUnavailableMessage", () => {
  it("returns R2 read-only message when provider is r2", () => {
    const msg = thumbnailUploadUnavailableMessage({ provider: "r2", directUpload: false });
    assert.match(msg, /R2.*read-only/i);
    assert.ok(!msg.includes("requires R2 storage (current: r2)"), "must not be self-contradictory");
  });

  it("returns generic message for non-r2 provider", () => {
    const msg = thumbnailUploadUnavailableMessage({ provider: "local", directUpload: false });
    assert.match(msg, /unavailable/i);
    assert.ok(!msg.includes("R2"), "should not mention R2 for non-r2 provider");
  });

  it("R2 message mentions enabling write credentials or choosing an existing image", () => {
    const msg = thumbnailUploadUnavailableMessage({ provider: "r2", directUpload: false });
    assert.ok(
      msg.toLowerCase().includes("write credentials") || msg.toLowerCase().includes("existing"),
      "should guide user to a solution"
    );
  });
});
