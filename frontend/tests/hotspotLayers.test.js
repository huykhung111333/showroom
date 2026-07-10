import { strict as assert } from "node:assert";
import { describe, it } from "node:test";

const { listHotspotLayers, filterHotspotsByHiddenLayers } = await import("../src/canvas/hotspotLayers.js");

describe("listHotspotLayers", () => {
  it("returns distinct, sorted, non-empty layerIds used across hotspots", () => {
    const hotspots = [
      { localId: "a", layerId: "exterior" },
      { localId: "b", layerId: "interior" },
      { localId: "c", layerId: "exterior" },
      { localId: "d", layerId: null },
      { localId: "e" },
    ];
    assert.deepEqual(listHotspotLayers(hotspots), ["exterior", "interior"]);
  });

  it("ignores blank/whitespace-only layerIds", () => {
    assert.deepEqual(listHotspotLayers([{ layerId: "  " }, { layerId: "" }]), []);
  });

  it("returns an empty array for non-array input", () => {
    assert.deepEqual(listHotspotLayers(null), []);
    assert.deepEqual(listHotspotLayers(undefined), []);
  });
});

describe("filterHotspotsByHiddenLayers", () => {
  const hotspots = [
    { localId: "a", layerId: "exterior" },
    { localId: "b", layerId: "interior" },
    { localId: "c", layerId: null },
  ];

  it("returns all hotspots when no layers are hidden", () => {
    assert.deepEqual(filterHotspotsByHiddenLayers(hotspots, []), hotspots);
    assert.deepEqual(filterHotspotsByHiddenLayers(hotspots, null), hotspots);
  });

  it("excludes hotspots whose layerId is hidden", () => {
    const result = filterHotspotsByHiddenLayers(hotspots, ["interior"]);
    assert.deepEqual(result.map((h) => h.localId), ["a", "c"]);
  });

  it("never hides a hotspot with no layerId, regardless of hidden set", () => {
    const result = filterHotspotsByHiddenLayers(hotspots, ["interior", "exterior"]);
    assert.deepEqual(result.map((h) => h.localId), ["c"]);
  });

  it("handles non-array hotspots input safely", () => {
    assert.deepEqual(filterHotspotsByHiddenLayers(null, ["x"]), []);
  });
});
