import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import {
  SHOWROOM_EDITOR_VIEWPORT_QUERY,
  isShowroomEditorViewportSupported,
} from "../src/admin/showroomEditorViewport.js";

describe("showroom editor viewport policy", () => {
  it("supports the exact 1280x720 boundary and rejects either smaller dimension", () => {
    assert.equal(isShowroomEditorViewportSupported(1280, 720), true);
    assert.equal(isShowroomEditorViewportSupported(1279, 720), false);
    assert.equal(isShowroomEditorViewportSupported(1280, 719), false);
  });

  it("keeps the runtime media query aligned with the numeric policy", () => {
    assert.equal(SHOWROOM_EDITOR_VIEWPORT_QUERY, "(min-width: 1280px) and (min-height: 720px)");
  });
});
