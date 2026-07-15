import { FieldError } from "../AdminCommon";

// Wraps a field in the same implicit-association <label> pattern already
// used throughout admin forms (see AdminApp.jsx's .admin-login-field) rather
// than an htmlFor/id pairing, so adopting this in Phase 4 is a markup
// substitution, not a new convention.
export function FormField({ label, error, help, required, children }) {
  return (
    <label className="admin-form-field">
      <span className="admin-form-field__label">
        {label}
        {required && <span aria-hidden="true"> *</span>}
      </span>
      {children}
      {help && !error && <span className="admin-form-field__help">{help}</span>}
      <FieldError error={error} />
    </label>
  );
}
