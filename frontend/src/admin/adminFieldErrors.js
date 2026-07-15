// Pure helpers for reading Zod's validateBody() error shape
// (`{ formErrors, fieldErrors }`, from `result.error.flatten()` in
// backend/src/middleware/errors.js) on the frontend. Kept in a plain .js
// module (not AdminCommon.jsx) so it can be unit-tested without a JSX
// transform — see tests/adminFieldErrors.test.js.

export function getFieldError(error, field) {
  return error?.details?.fieldErrors?.[field]?.[0] ?? null;
}

// Returns the first field in `fields` (visual form order) that has a
// server-side validation error, or null if none do.
export function firstFieldWithError(error, fields) {
  if (!error) return null;
  for (const field of fields) {
    if (getFieldError(error, field)) return field;
  }
  return null;
}
