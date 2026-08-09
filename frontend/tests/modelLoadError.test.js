import assert from "node:assert/strict";
import test from "node:test";
import { resolveModelLoadErrorKey } from "../src/scene-preparation/modelLoadError.js";

test("maps lifecycle timeout to a timeout-specific recovery message", () => {
  assert.equal(resolveModelLoadErrorKey("timeout"), "modelLoadTimeout");
});

test("maps an HTTP 404 loader error to the storage-missing message", () => {
  assert.equal(
    resolveModelLoadErrorKey('fetch for "https://assets.example/model.glb" responded with 404: Not Found'),
    "modelFileNotFound",
  );
});

test("maps network and CORS failures without claiming the file is missing", () => {
  assert.equal(resolveModelLoadErrorKey("Failed to fetch"), "modelLoadNetwork");
  assert.equal(resolveModelLoadErrorKey("CORS request blocked"), "modelLoadNetwork");
});

test("maps recognizable GLB parse failures to an invalid-model message", () => {
  assert.equal(resolveModelLoadErrorKey("Invalid GLB header"), "modelFileInvalid");
  assert.equal(resolveModelLoadErrorKey("Unexpected token while parsing glTF"), "modelFileInvalid");
});

test("falls back to a generic load failure for unknown reasons", () => {
  assert.equal(resolveModelLoadErrorKey("MODEL_LOAD"), "modelFileFailedToLoad");
  assert.equal(resolveModelLoadErrorKey(null), "modelFileFailedToLoad");
});
