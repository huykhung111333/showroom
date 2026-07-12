import assert from "node:assert/strict";
import test from "node:test";

import {
  applyProductGuidedTourMigration,
  applyGuidedTourResolutions,
  previewProductGuidedTourMigration,
  previewGuidedTourMigration,
} from "../src/lib/guidedTourMigration.js";

function config(overrides = {}) {
  return {
    hotspots: [{
      localId: "hs-1",
      title: "Hotspot",
      description: "Hotspot body",
      marker: { position: [0, 0, 0] },
      focus: { enabled: true, cameraPosition: [0, 1, 2], target: [0, 0, 0] },
    }],
    tour: {
      enabled: true,
      steps: [{
        localId: "ts-1",
        hotspotId: "hs-1",
        title: "Tour title",
        description: "Tour body",
        cameraPosition: [1, 2, 3],
        cameraTarget: [0, 1, 0],
        transitionPreset: "fly_in",
        duration: 2200,
      }],
    },
    ...overrides,
  };
}

test("previews class-A conversion without mutating the source", () => {
  const source = config();
  const before = structuredClone(source);
  const preview = previewGuidedTourMigration(source);

  assert.equal(preview.status, "ready");
  assert.deepEqual(source, before);
  assert.deepEqual(preview.patch.hotspotNavigation, { enabled: true, showNumbers: true });
  assert.equal(preview.patch.hotspots[0].displayOrder, 0);
  assert.equal(preview.patch.hotspots[0].title, "Tour title");
  assert.deepEqual(preview.patch.hotspots[0].focus, {
    enabled: true,
    cameraPosition: [1, 2, 3],
    target: [0, 1, 0],
    transitionPreset: "fly_in",
    easingId: "smooth",
    durationMs: 2200,
  });
  assert.equal(preview.patch.tour, undefined, "legacy tour must not be rewritten or deleted");
});

test("conversion is idempotent", () => {
  const first = previewGuidedTourMigration(config());
  const migrated = { ...config(), ...first.patch };
  const second = previewGuidedTourMigration(migrated);
  assert.equal(second.status, "already-migrated");
  assert.deepEqual(second.patch, {});
});

test("blocked previews return explicit conflicts and no patch", () => {
  const source = config({
    tour: { enabled: true, steps: [{ localId: "camera", cameraPosition: [0, 1, 3], cameraTarget: [0, 0, 0] }] },
  });
  const preview = previewGuidedTourMigration(source);
  assert.equal(preview.status, "blocked");
  assert.deepEqual(preview.patch, {});
  assert.equal(preview.blockers[0].code, "STEP_WITHOUT_HOTSPOT");
});

test("requires explicit resolution for camera-only and broken-reference steps", () => {
  const source = config({
    tour: {
      enabled: true,
      steps: [
        { localId: "camera", cameraPosition: [0, 1, 3], cameraTarget: [0, 0, 0] },
        { localId: "broken", hotspotId: "missing", cameraPosition: [0, 1, 3], cameraTarget: [0, 0, 0] },
      ],
    },
  });
  assert.throws(() => applyGuidedTourResolutions(source, {}), /camera/);

  const resolved = applyGuidedTourResolutions(source, {
    steps: {
      camera: { action: "discard" },
      broken: { action: "map_hotspot", hotspotId: "hs-1" },
    },
  });
  assert.equal(resolved.tour.steps.length, 1);
  assert.equal(resolved.tour.steps[0].hotspotId, "hs-1");
});

test("resolves hotspot tour-step references only through allowlisted actions", () => {
  const source = config({
    hotspots: [{
      localId: "hs-1",
      marker: { position: [0, 0, 0] },
      action: { type: "play_tour_step", tourStepId: "missing" },
      visibilityRule: { mode: "tour_step", tourStepId: "missing" },
    }],
  });
  assert.throws(() => applyGuidedTourResolutions(source, { hotspotReferences: {} }), /hotspot reference/);

  const resolved = applyGuidedTourResolutions(source, {
    hotspotReferences: {
      "hs-1:action": { action: "clear_action" },
      "hs-1:visibility": { action: "always_visible" },
    },
  });
  assert.equal(resolved.hotspots[0].action.type, "show_panel");
  assert.equal(resolved.hotspots[0].action.tourStepId, null);
  assert.equal(resolved.hotspots[0].visibilityRule.mode, "always");
  assert.equal(resolved.hotspots[0].visibilityRule.tourStepId, null);
});

test("rejects unknown resolution actions and hotspot ids", () => {
  const source = config({ tour: { steps: [{ localId: "camera", cameraPosition: [0, 1, 3], cameraTarget: [0, 0, 0] }] } });
  assert.throws(
    () => applyGuidedTourResolutions(source, { steps: { camera: { action: "map_hotspot", hotspotId: "unknown" } } }),
    /unknown hotspot/,
  );
  assert.throws(
    () => applyGuidedTourResolutions(source, { steps: { camera: { action: "execute_code" } } }),
    /Unsupported resolution/,
  );
});

test("previews a product draft without writing", async () => {
  let writes = 0;
  const client = {
    productDraft: {
      findUnique: async () => ({ productId: "p-1", configSnapshot: config() }),
      update: async () => { writes += 1; },
    },
  };
  const result = await previewProductGuidedTourMigration("p-1", {}, client);
  assert.equal(result.status, "ready");
  assert.equal(writes, 0);
});

test("apply requires exact per-product confirmation and validates inside a transaction", async () => {
  let stored = config();
  let transactionCalls = 0;
  const tx = {
    productDraft: {
      findUnique: async () => ({ productId: "p-1", configSnapshot: stored }),
      update: async ({ data }) => {
        stored = data.configSnapshot;
        return { productId: "p-1", configSnapshot: stored };
      },
    },
  };
  const client = {
    $transaction: async (operation) => {
      transactionCalls += 1;
      return operation(tx);
    },
  };
  await assert.rejects(
    applyProductGuidedTourMigration("p-1", { confirmProductId: "wrong", validateDraft: async () => ({ valid: true }) }, client),
    /confirmation/,
  );
  const result = await applyProductGuidedTourMigration(
    "p-1",
    { confirmProductId: "p-1", validateDraft: async () => ({ valid: true, errors: [], warnings: [] }) },
    client,
  );
  assert.equal(result.status, "applied");
  assert.equal(transactionCalls, 1);
  assert.equal(stored.hotspotNavigation.enabled, true);
  assert.ok(stored.tour.steps.length > 0, "legacy tour remains recoverable");
});

test("failed validation aborts apply with a sanitized migration error", async () => {
  const original = config();
  let stored = original;
  const tx = {
    productDraft: {
      findUnique: async () => ({ productId: "p-1", configSnapshot: stored }),
      update: async ({ data }) => { stored = data.configSnapshot; },
    },
  };
  const client = { $transaction: async (operation) => operation(tx) };
  await assert.rejects(
    applyProductGuidedTourMigration(
      "p-1",
      { confirmProductId: "p-1", validateDraft: async () => ({ valid: false, errors: [{ code: "BAD" }] }) },
      client,
    ),
    /validation failed: BAD/,
  );
});
