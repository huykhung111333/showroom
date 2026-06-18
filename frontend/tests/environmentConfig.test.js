import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { validateEnvironmentsResponse } from "../src/api/responseValidation.js";
import {
  ENVIRONMENTS,
  applyEnvironments,
  getEnvironmentById,
} from "../src/config/environmentConfig.js";

describe("environment response normalization", () => {
  it("adds look preset defaults for legacy API responses", () => {
    const environments = validateEnvironmentsResponse([
      {
        id: "studio",
        name: "Studio",
        hdrUrl: "http://cdn.example/hdr/studio.hdr",
        ambientIntensity: 0.8,
        directionalIntensity: 1.4,
        directionalPosition: [4, 6, 4],
        isDefault: true,
      },
    ]);

    assert.equal(environments[0].environmentIntensity, 1);
    assert.equal(environments[0].backgroundMode, "color");
    assert.equal(environments[0].backgroundColor, "#f2f0eb");
    assert.equal(environments[0].backgroundBlurriness, 0.35);
  });

  it("preserves explicit look preset values", () => {
    const environments = validateEnvironmentsResponse([
      {
        id: "gallery",
        name: "Gallery",
        hdrUrl: "http://cdn.example/hdr/gallery.hdr",
        ambientIntensity: 0.4,
        directionalIntensity: 0.9,
        directionalPosition: [-4, 4, 3],
        environmentIntensity: 1.35,
        backgroundMode: "blurred-hdr",
        backgroundColor: "#e8eef5",
        backgroundBlurriness: 0.5,
        isDefault: false,
      },
    ]);

    assert.equal(environments[0].environmentIntensity, 1.35);
    assert.equal(environments[0].backgroundMode, "blurred-hdr");
    assert.equal(environments[0].backgroundColor, "#e8eef5");
    assert.equal(environments[0].backgroundBlurriness, 0.5);
  });

  it("rejects invalid look preset values", () => {
    assert.throws(
      () =>
        validateEnvironmentsResponse([
          {
            id: "bad",
            name: "Bad",
            hdrUrl: "http://cdn.example/hdr/bad.hdr",
            ambientIntensity: 0.4,
            directionalIntensity: 0.9,
            directionalPosition: [1, 2, 3],
            backgroundMode: "wallpaper",
          },
        ]),
      /backgroundMode/,
    );
  });
});

describe("environment config", () => {
  it("stores normalized look preset values for runtime lookup", () => {
    applyEnvironments([
      {
        id: "legacy",
        name: "Legacy",
        hdrUrl: "http://cdn.example/hdr/legacy.hdr",
        ambientIntensity: 0.5,
        directionalIntensity: 0.8,
        directionalPosition: [1, 2, 3],
        isDefault: true,
      },
    ]);

    assert.equal(ENVIRONMENTS.length, 1);
    assert.equal(getEnvironmentById("legacy").hdrPath, "http://cdn.example/hdr/legacy.hdr");
    assert.equal(getEnvironmentById("legacy").environmentIntensity, 1);
    assert.equal(getEnvironmentById("legacy").backgroundMode, "color");
  });
});
