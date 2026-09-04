import assert from "node:assert/strict";
import test from "node:test";
import {
  getShowroomLookPreset,
  resolveActiveShowroomLookPreset,
  SHOWROOM_LOOK_PRESETS,
} from "../src/admin/showroom-editor/showroomLookPresets.js";

test("every showroom look preset is a bounded room, environment, and lighting patch", () => {
  for (const preset of SHOWROOM_LOOK_PRESETS) {
    assert.ok(preset.id);
    assert.ok(Object.keys(preset.roomConfig).length > 0);
    assert.ok(Object.keys(preset.environmentConfig).length > 0);
    assert.ok(Object.keys(preset.lightingConfig).length > 0);
  }
});

test("the active look is derived from draft values instead of persisted as UI state", () => {
  const preset = getShowroomLookPreset("gallery");
  const config = {
    roomConfig: { ...preset.roomConfig },
    environmentConfig: { id: "keep-current-hdr", ...preset.environmentConfig },
    lightingConfig: { ...preset.lightingConfig },
  };

  assert.equal(resolveActiveShowroomLookPreset(config), "gallery");
  assert.equal(resolveActiveShowroomLookPreset({
    ...config,
    lightingConfig: { ...config.lightingConfig, exposure: 1.4 },
  }), null);
});

test("unknown look presets are rejected instead of producing an unbounded patch", () => {
  assert.equal(getShowroomLookPreset("unknown"), null);
});
