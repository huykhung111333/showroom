/**
 * Unit tests for productEditorModel.js — the pure business logic behind the
 * product editor form. Runs with Node's built-in test runner (node --test).
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildProductPayload,
  createEmptyProductForm,
  mapProductConfigToForm,
  moveItem,
  normalizeTourOrder,
  validateCollection,
  validateProductForm,
} from "../src/admin/productEditorModel.js";

// ── Helpers ───────────────────────────────────────────────────────────────────

function validForm(overrides = {}) {
  return {
    id: "chair-oak",
    name: "Oak Chair",
    description: "A sturdy chair.",
    modelKey: "models/chair/model.glb",
    modelAsset: null,
    defaultColorId: "",
    defaultMaterialId: "",
    colors: [],
    materials: [],
    hotspots: [],
    tourSteps: [],
    ...overrides,
  };
}

function makeColor(id = "c1", label = "Red", value = "#ff0000") {
  return { id, label, value, preserveOriginal: false };
}

function makeMaterial(id = "m1", label = "Wood", roughness = 0.5, metalness = 0) {
  return { id, label, roughness, metalness, preserveOriginal: false };
}

function makeHotspot(id = "h1") {
  return {
    id,
    title: "Leg detail",
    description: "",
    markerPosition: [0, 0.3, 0],
    cameraPosition: [0, 1, 1],
    target: [0, 0.3, 0],
  };
}

function makeTourStep(id = "s1", hotspotId = null) {
  return {
    id,
    order: 0,
    hotspotId,
    title: "Welcome",
    description: "",
    cameraPosition: [0, 1, 2],
    target: [0, 0.5, 0],
    duration: 1.5,
  };
}

// ── createEmptyProductForm ────────────────────────────────────────────────────

describe("createEmptyProductForm", () => {
  it("returns empty arrays and blank strings", () => {
    const form = createEmptyProductForm();
    assert.deepEqual(form.colors, []);
    assert.deepEqual(form.materials, []);
    assert.deepEqual(form.hotspots, []);
    assert.deepEqual(form.tourSteps, []);
    assert.equal(form.id, "");
    assert.equal(form.name, "");
    assert.equal(form.modelKey, "");
  });
});

// ── moveItem ─────────────────────────────────────────────────────────────────

describe("moveItem", () => {
  const items = ["a", "b", "c", "d"];

  it("moves an item one step forward", () => {
    assert.deepEqual(moveItem(items, 1, 1), ["a", "c", "b", "d"]);
  });

  it("moves an item one step backward", () => {
    assert.deepEqual(moveItem(items, 2, -1), ["a", "c", "b", "d"]);
  });

  it("returns same array when moving first item backward", () => {
    const result = moveItem(items, 0, -1);
    assert.deepEqual(result, items);
  });

  it("returns same array when moving last item forward", () => {
    const result = moveItem(items, 3, 1);
    assert.deepEqual(result, items);
  });

  it("does not mutate original array", () => {
    const original = ["x", "y", "z"];
    moveItem(original, 0, 1);
    assert.deepEqual(original, ["x", "y", "z"]);
  });
});

// ── normalizeTourOrder ────────────────────────────────────────────────────────

describe("normalizeTourOrder", () => {
  it("assigns sequential order starting from 0", () => {
    const steps = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const result = normalizeTourOrder(steps);
    assert.equal(result[0].order, 0);
    assert.equal(result[1].order, 1);
    assert.equal(result[2].order, 2);
  });

  it("overwrites existing order values", () => {
    const steps = [{ id: "a", order: 99 }, { id: "b", order: 0 }];
    const result = normalizeTourOrder(steps);
    assert.equal(result[0].order, 0);
    assert.equal(result[1].order, 1);
  });

  it("preserves other fields", () => {
    const steps = [{ id: "a", title: "Intro", cameraPosition: [1, 2, 3] }];
    const result = normalizeTourOrder(steps);
    assert.equal(result[0].title, "Intro");
    assert.deepEqual(result[0].cameraPosition, [1, 2, 3]);
  });

  it("handles empty array", () => {
    assert.deepEqual(normalizeTourOrder([]), []);
  });

  it("does not mutate original items", () => {
    const steps = [{ id: "a", order: 5 }];
    normalizeTourOrder(steps);
    assert.equal(steps[0].order, 5);
  });
});

// ── validateProductForm ───────────────────────────────────────────────────────

describe("validateProductForm — required fields", () => {
  it("passes a completely valid minimal form", () => {
    const { fieldErrors, formErrors } = validateProductForm(validForm());
    assert.equal(fieldErrors.id, null);
    assert.equal(fieldErrors.name, null);
    assert.equal(fieldErrors.modelKey, null);
    assert.equal(formErrors.length, 0);
  });

  it("requires product ID", () => {
    const { fieldErrors } = validateProductForm(validForm({ id: "" }));
    assert.ok(fieldErrors.id);
  });

  it("requires product name", () => {
    const { fieldErrors } = validateProductForm(validForm({ name: "  " }));
    assert.ok(fieldErrors.name);
  });

  it("requires model key", () => {
    const { fieldErrors } = validateProductForm(validForm({ modelKey: "" }));
    assert.ok(fieldErrors.modelKey);
  });
});

describe("validateProductForm — color validation", () => {
  it("passes valid colors", () => {
    const form = validForm({ colors: [makeColor("c1", "Red", "#ff0000")] });
    const { formErrors } = validateProductForm(form);
    assert.equal(formErrors.length, 0);
  });

  it("rejects color with missing ID", () => {
    const form = validForm({ colors: [{ id: "", label: "Red", value: "#f00", preserveOriginal: false }] });
    const { formErrors } = validateProductForm(form);
    assert.ok(formErrors.some((e) => e.includes("Color 1 ID")));
  });

  it("rejects duplicate color IDs", () => {
    const form = validForm({ colors: [makeColor("c1"), makeColor("c1")] });
    const { formErrors } = validateProductForm(form);
    assert.ok(formErrors.some((e) => e.includes('"c1"')));
  });

  it("rejects color with missing label", () => {
    const form = validForm({ colors: [{ id: "c1", label: "", value: "#f00", preserveOriginal: false }] });
    const { formErrors } = validateProductForm(form);
    assert.ok(formErrors.some((e) => e.includes("Color 1 label")));
  });

  it("rejects invalid hex color value", () => {
    const form = validForm({ colors: [makeColor("c1", "Red", "not-hex")] });
    const { formErrors } = validateProductForm(form);
    assert.ok(formErrors.some((e) => e.includes("hex")));
  });

  it("allows null/empty color value (no color tint)", () => {
    const form = validForm({ colors: [{ id: "c1", label: "Red", value: null, preserveOriginal: false }] });
    const { formErrors } = validateProductForm(form);
    assert.equal(formErrors.length, 0);
  });
});

describe("validateProductForm — material validation", () => {
  it("passes valid material", () => {
    const form = validForm({ materials: [makeMaterial()] });
    assert.equal(validateProductForm(form).formErrors.length, 0);
  });

  it("rejects roughness out of range", () => {
    const form = validForm({ materials: [makeMaterial("m1", "Wood", 1.5, 0)] });
    const { formErrors } = validateProductForm(form);
    assert.ok(formErrors.some((e) => e.includes("roughness")));
  });

  it("allows null roughness (preserves model default)", () => {
    const m = { id: "m1", label: "Wood", roughness: null, metalness: null, preserveOriginal: false };
    assert.equal(validateProductForm(validForm({ materials: [m] })).formErrors.length, 0);
  });
});

describe("validateProductForm — hotspot validation", () => {
  it("passes valid hotspot", () => {
    const form = validForm({ hotspots: [makeHotspot()] });
    assert.equal(validateProductForm(form).formErrors.length, 0);
  });

  it("rejects hotspot with missing title", () => {
    const h = { ...makeHotspot(), title: "" };
    const { formErrors } = validateProductForm(validForm({ hotspots: [h] }));
    assert.ok(formErrors.some((e) => e.includes("Hotspot 1 title")));
  });

  it("rejects hotspot with invalid markerPosition", () => {
    const h = { ...makeHotspot(), markerPosition: [0, 0] }; // only 2 elements
    const { formErrors } = validateProductForm(validForm({ hotspots: [h] }));
    assert.ok(formErrors.some((e) => e.includes("marker position")));
  });
});

describe("validateProductForm — tour step validation", () => {
  it("passes valid tour step without hotspot reference", () => {
    const form = validForm({ tourSteps: [makeTourStep()] });
    assert.equal(validateProductForm(form).formErrors.length, 0);
  });

  it("rejects tour step referencing a missing hotspot", () => {
    const form = validForm({ hotspots: [], tourSteps: [makeTourStep("s1", "h-missing")] });
    const { formErrors } = validateProductForm(form);
    assert.ok(formErrors.some((e) => e.includes("missing hotspot")));
  });

  it("passes tour step referencing an existing hotspot", () => {
    const form = validForm({
      hotspots: [makeHotspot("h1")],
      tourSteps: [makeTourStep("s1", "h1")],
    });
    assert.equal(validateProductForm(form).formErrors.length, 0);
  });

  it("rejects tour step with zero duration", () => {
    const s = { ...makeTourStep(), duration: 0 };
    const { formErrors } = validateProductForm(validForm({ tourSteps: [s] }));
    assert.ok(formErrors.some((e) => e.includes("duration")));
  });
});

describe("validateProductForm — default references", () => {
  it("rejects defaultColorId pointing to non-existent color", () => {
    const form = validForm({ defaultColorId: "missing", colors: [makeColor("c1")] });
    const { formErrors } = validateProductForm(form);
    assert.ok(formErrors.some((e) => e.includes("Default color")));
  });

  it("passes when defaultColorId matches an existing color", () => {
    const form = validForm({ defaultColorId: "c1", colors: [makeColor("c1")] });
    assert.equal(validateProductForm(form).formErrors.length, 0);
  });

  it("passes when defaultColorId is empty (no default)", () => {
    const form = validForm({ defaultColorId: "", colors: [makeColor("c1")] });
    assert.equal(validateProductForm(form).formErrors.length, 0);
  });
});

// ── buildProductPayload ───────────────────────────────────────────────────────

describe("buildProductPayload", () => {
  it("trims id, name and description", () => {
    const form = validForm({ id: "  chair ", name: " Oak Chair ", description: "  nice  " });
    const payload = buildProductPayload(form);
    assert.equal(payload.id, "chair");
    assert.equal(payload.name, "Oak Chair");
    assert.equal(payload.description, "nice");
  });

  it("maps empty description to null", () => {
    const form = validForm({ description: "   " });
    assert.equal(buildProductPayload(form).description, null);
  });

  it("uses modelKey as modelUrl", () => {
    const form = validForm({ modelKey: "models/chair.glb" });
    assert.equal(buildProductPayload(form).modelUrl, "models/chair.glb");
  });

  it("maps empty defaultColorId to null", () => {
    const form = validForm({ defaultColorId: "" });
    assert.equal(buildProductPayload(form).defaultColorId, null);
  });

  it("normalizes tour step order in the payload", () => {
    const form = validForm({ tourSteps: [makeTourStep("s1"), makeTourStep("s2")] });
    const payload = buildProductPayload(form);
    assert.equal(payload.tourSteps[0].order, 0);
    assert.equal(payload.tourSteps[1].order, 1);
  });
});

// ── validateCollection ────────────────────────────────────────────────────────

describe("validateCollection", () => {
  it("rejects non-array input", () => {
    const result = validateCollection("colors", "not an array", validForm());
    assert.equal(result.success, false);
    assert.ok(result.errors.some((e) => e.includes("array")));
  });

  it("returns success for a valid colors array", () => {
    const colors = [makeColor("c1")];
    const result = validateCollection("colors", colors, validForm());
    assert.equal(result.success, true);
    assert.deepEqual(result.value, colors.map((c) => ({
      id: c.id,
      label: c.label,
      value: c.value,
      preserveOriginal: c.preserveOriginal,
    })));
  });

  it("returns errors for invalid colors in the array", () => {
    const colors = [{ id: "", label: "", value: null, preserveOriginal: false }];
    const result = validateCollection("colors", colors, validForm());
    assert.equal(result.success, false);
    assert.ok(result.errors.length > 0);
  });

  it("normalizes tour step order on success", () => {
    const base = validForm();
    const steps = [makeTourStep("s1"), makeTourStep("s2")];
    const result = validateCollection("tourSteps", steps, base);
    assert.equal(result.success, true);
    assert.equal(result.value[0].order, 0);
    assert.equal(result.value[1].order, 1);
  });
});

// ── mapProductConfigToForm ────────────────────────────────────────────────────

describe("mapProductConfigToForm", () => {
  const apiConfig = {
    id: "chair",
    name: "Chair",
    description: "Comfy",
    modelKey: "models/chair.glb",
    modelAsset: { id: "a1", status: "READY" },
    defaultColorId: "c1",
    defaultMaterialId: "m1",
    colors: [{ id: "c1", label: "Red", value: "#ff0000", preserveOriginal: false }],
    materials: [{ id: "m1", label: "Wood", roughness: 0.5, metalness: 0, preserveOriginal: false }],
    hotspots: [makeHotspot("h1")],
    tourSteps: [{ ...makeTourStep("s1"), order: 99 }],
  };

  it("maps top-level fields correctly", () => {
    const form = mapProductConfigToForm(apiConfig);
    assert.equal(form.id, "chair");
    assert.equal(form.name, "Chair");
    assert.equal(form.modelKey, "models/chair.glb");
    assert.deepEqual(form.modelAsset, { id: "a1", status: "READY" });
  });

  it("normalizes tour step order", () => {
    const form = mapProductConfigToForm(apiConfig);
    assert.equal(form.tourSteps[0].order, 0);
  });

  it("deep-copies hotspot position arrays so mutations do not affect the source", () => {
    const form = mapProductConfigToForm(apiConfig);
    form.hotspots[0].markerPosition[0] = 999;
    assert.notEqual(apiConfig.hotspots[0].markerPosition[0], 999);
  });

  it("falls back to modelUrl when modelKey is absent", () => {
    const config = { ...apiConfig, modelKey: undefined, modelUrl: "models/fallback.glb" };
    const form = mapProductConfigToForm(config);
    assert.equal(form.modelKey, "models/fallback.glb");
  });
});
