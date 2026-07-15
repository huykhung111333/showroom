import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { firstFieldWithError, getFieldError } from "../src/admin/adminFieldErrors.js";

// Mirrors the shape backend/src/middleware/errors.js sends for a validateBody()
// failure — Zod's result.error.flatten(): { formErrors, fieldErrors }.
function fieldErrorResponse(fieldErrors) {
  return { message: "Invalid request body", details: { formErrors: [], fieldErrors } };
}

describe("getFieldError", () => {
  it("returns the first message for a field with a validation error", () => {
    const error = fieldErrorResponse({ email: ["Invalid email"], displayName: ["Required"] });
    assert.equal(getFieldError(error, "email"), "Invalid email");
    assert.equal(getFieldError(error, "displayName"), "Required");
  });

  it("returns null for a field with no error", () => {
    const error = fieldErrorResponse({ email: ["Invalid email"] });
    assert.equal(getFieldError(error, "temporaryPassword"), null);
  });

  it("returns null when error is null/undefined", () => {
    assert.equal(getFieldError(null, "email"), null);
    assert.equal(getFieldError(undefined, "email"), null);
  });

  it("returns null when error.details is missing (e.g. a network/timeout error)", () => {
    assert.equal(getFieldError(new Error("Network error"), "email"), null);
  });

  it("returns null when details carries the flat validationErrors shape instead of fieldErrors", () => {
    // Asset/product/showroom publish-gate errors use a different shape
    // (details.validationErrors: string[]) — getFieldError must not crash on it.
    const error = { message: "Product cannot be published", details: { validationErrors: ["Model asset is missing"] } };
    assert.equal(getFieldError(error, "modelAssetId"), null);
  });
});

describe("firstFieldWithError", () => {
  it("returns the first field (in the given order) that has an error", () => {
    const error = fieldErrorResponse({ temporaryPassword: ["Too short"], displayName: ["Required"] });
    assert.equal(firstFieldWithError(error, ["email", "displayName", "temporaryPassword"]), "displayName");
  });

  it("returns null when no listed field has an error", () => {
    const error = fieldErrorResponse({ organizationId: ["Unknown organization"] });
    assert.equal(firstFieldWithError(error, ["email", "displayName"]), null);
  });

  it("returns null when error is falsy", () => {
    assert.equal(firstFieldWithError(null, ["email"]), null);
  });
});
