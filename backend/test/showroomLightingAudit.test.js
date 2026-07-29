import assert from "node:assert/strict";
import test from "node:test";
import { summarizeShowroomLighting } from "../src/lib/showroomLightingAudit.js";

test("summarizes profiles, limits and draft/published mismatches without mutating input", () => {
  const showrooms = [
    {
      id: "legacy",
      name: "Legacy",
      draft: { configSnapshot: { lightingConfig: { ceilingLights: [] } } },
      publishedConfig: { configSnapshot: { lightingConfig: { renderProfile: "legacy-v1", ceilingLights: [] } } },
    },
    {
      id: "modern",
      name: "Modern",
      draft: {
        configSnapshot: {
          lightingConfig: {
            renderProfile: "studio-v2",
            ceilingLights: Array.from({ length: 13 }, (_, index) => ({
              id: `light-${index}`,
              type: "spot",
              castShadow: index < 3,
            })),
          },
        },
      },
      publishedConfig: { configSnapshot: { lightingConfig: { renderProfile: "legacy-v1" } } },
    },
  ];
  const before = structuredClone(showrooms);
  const report = summarizeShowroomLighting(showrooms);

  assert.equal(report.showroomCount, 2);
  assert.equal(report.missingProfileSnapshots, 1);
  assert.equal(report.legacyShowrooms, 1);
  assert.equal(report.modernShowrooms, 1);
  assert.equal(report.overLightLimit.length, 1);
  assert.equal(report.overShadowLimit.length, 1);
  assert.equal(report.profileMismatch.length, 1);
  assert.deepEqual(showrooms, before);
});
