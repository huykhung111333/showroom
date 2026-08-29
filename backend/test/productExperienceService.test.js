import assert from "node:assert/strict";
import test from "node:test";
import { resolveProductExperienceConfig } from "../src/lib/productExperienceService.js";

const config = {
  viewMode: "experience",
  experienceConfig: {
    roomAssetId: "room-loft",
    productTransform: {
      position: [1, 0, -2],
      rotation: [0, 0.5, 0],
      scale: [1, 1, 1],
    },
  },
};

function clientFor(asset) {
  return { asset: { findUnique: async () => asset } };
}

test("Experience serialization resolves only a transient room URL", async () => {
  const result = await resolveProductExperienceConfig({}, config, {
    client: clientFor({
      id: "room-loft",
      key: "rooms/loft.glb",
      kind: "MODEL",
      status: "READY",
      metadata: { name: "Loft" },
      validationErrors: [],
      publicAvailability: "AVAILABLE",
      tags: [{ tag: "PRODUCT_EXPERIENCE_ROOM" }],
    }),
    resolvePublicUrl: (key) => `https://assets.test/${key}`,
  });

  assert.deepEqual(result, {
    ...config.experienceConfig,
    roomAsset: { id: "room-loft", name: "Loft" },
    roomUrl: "https://assets.test/rooms/loft.glb",
    roomReady: true,
    warningCode: null,
  });
  assert.equal("roomUrl" in config.experienceConfig, false);
});

test("Experience serialization with an unavailable room remains non-ready for Orbit fallback", async () => {
  const result = await resolveProductExperienceConfig({}, config, {
    client: clientFor({
      id: "room-loft",
      key: "rooms/loft.glb",
      kind: "MODEL",
      status: "READY",
      metadata: {},
      validationErrors: [],
      publicAvailability: "UNAVAILABLE",
      tags: [{ tag: "PRODUCT_EXPERIENCE_ROOM" }],
    }),
  });

  assert.equal(result.roomReady, false);
  assert.equal(result.roomUrl, null);
  assert.equal(result.warningCode, "PUBLIC_ASSET_UNAVAILABLE");
});
