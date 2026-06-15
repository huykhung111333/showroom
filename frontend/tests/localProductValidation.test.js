import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { validateGlbFile } from "../src/showroom-v2/editor/localProductValidation.js";

// --- Helpers ---

// Build a valid GLB header buffer (12 bytes)
function makeGlbHeader(magic = 0x46546c67, version = 2, length = 12) {
  const buf = new ArrayBuffer(12);
  const view = new DataView(buf);
  view.setUint32(0, magic, true);
  view.setUint32(4, version, true);
  view.setUint32(8, length, true);
  return buf;
}

// File stub that supports .slice().arrayBuffer()
function makeFile(name, sizeOrBuffer) {
  const isBuffer = sizeOrBuffer instanceof ArrayBuffer;
  const buffer = isBuffer ? sizeOrBuffer : new ArrayBuffer(sizeOrBuffer);
  const size = buffer.byteLength;
  return {
    name,
    size,
    slice(start, end) {
      const sliced = buffer.slice(start ?? 0, end ?? size);
      return { arrayBuffer: () => Promise.resolve(sliced) };
    },
  };
}

const MAX_BYTES = 50 * 1024 * 1024; // 50 MB

describe("validateGlbFile", () => {
  it("returns error for null file", async () => {
    const err = await validateGlbFile(null, MAX_BYTES);
    assert.ok(typeof err === "string" && err.length > 0);
  });

  it("rejects non-.glb extension", async () => {
    const file = makeFile("model.obj", makeGlbHeader());
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.ok(err?.includes(".glb"));
  });

  it("rejects file without extension", async () => {
    const file = makeFile("model", makeGlbHeader());
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.ok(err?.includes(".glb"));
  });

  it("rejects oversized file", async () => {
    // Fake a large size by overriding size after creation
    const file = { ...makeFile("model.glb", makeGlbHeader()), size: MAX_BYTES + 1 };
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.ok(err?.includes("too large"));
  });

  it("uses 100 MB fallback when maxBytes is null", async () => {
    const file = { ...makeFile("model.glb", makeGlbHeader()), size: 50 * 1024 * 1024 };
    const err = await validateGlbFile(file, null);
    assert.equal(err, null);
  });

  it("rejects file smaller than 12 bytes", async () => {
    const file = makeFile("model.glb", new ArrayBuffer(8));
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.ok(err?.includes("too small"));
  });

  it("rejects invalid magic bytes", async () => {
    const file = makeFile("model.glb", makeGlbHeader(0xDEADBEEF));
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.ok(err?.includes("magic bytes") || err?.includes("valid GLB"));
  });

  it("rejects GLB version 1", async () => {
    const file = makeFile("model.glb", makeGlbHeader(0x46546c67, 1));
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.ok(err?.includes("version") && err?.includes("1"));
  });

  it("rejects GLB version 3", async () => {
    const file = makeFile("model.glb", makeGlbHeader(0x46546c67, 3));
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.ok(err?.includes("version") && err?.includes("3"));
  });

  it("accepts a valid GLB file", async () => {
    const file = makeFile("model.glb", makeGlbHeader());
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.equal(err, null);
  });

  it("accepts a valid GLB file at exactly the size limit", async () => {
    const file = { ...makeFile("product.glb", makeGlbHeader()), size: MAX_BYTES };
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.equal(err, null);
  });

  it("error message includes file size in MB when oversized", async () => {
    const file = { ...makeFile("model.glb", makeGlbHeader()), size: 75 * 1024 * 1024 };
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.ok(err?.includes("75.0 MB"));
  });

  it("error message includes limit in MB when oversized", async () => {
    const file = { ...makeFile("model.glb", makeGlbHeader()), size: MAX_BYTES + 1 };
    const err = await validateGlbFile(file, MAX_BYTES);
    assert.ok(err?.includes("50 MB"));
  });
});
