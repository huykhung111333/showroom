export function AdminError({ error }) {
  const validationErrors = error.details?.validationErrors;
  return (
    <div className="admin-error" role="alert">
      <div>{error.message}</div>
      {error.requestId && <div>Request ID: <code>{error.requestId}</code></div>}
      {Array.isArray(validationErrors) && validationErrors.length > 0 && (
        <ul>{validationErrors.map((message) => <li key={message}>{message}</li>)}</ul>
      )}
    </div>
  );
}

export function ValidationSummary({ errors }) {
  if (errors.length === 0) return null;
  return (
    <div className="admin-error" role="alert">
      <strong>Fix these validation issues before saving:</strong>
      <ul>{errors.map((message) => <li key={message}>{message}</li>)}</ul>
    </div>
  );
}

export function Vector3Fields({ label, value, onChange }) {
  return (
    <fieldset className="admin-vector">
      <legend>{label}</legend>
      {["X", "Y", "Z"].map((axis, index) => (
        <label key={axis}>
          <span>{axis}</span>
          <input
            aria-label={`${label} ${axis}`}
            type="number"
            step="any"
            value={Number.isFinite(value?.[index]) ? value[index] : ""}
            onChange={(event) => {
              const next = [...(Array.isArray(value) && value.length === 3 ? value : [0, 0, 0])];
              next[index] = event.target.value === "" ? Number.NaN : Number(event.target.value);
              onChange(next);
            }}
          />
        </label>
      ))}
    </fieldset>
  );
}

export function AdvancedJsonEditor({ label, value, onApply }) {
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState("");
  const [error, setError] = React.useState(null);

  function toggle() {
    if (!open) setDraft(JSON.stringify(value, null, 2));
    setError(null);
    setOpen(!open);
  }

  function apply() {
    try {
      const result = onApply(JSON.parse(draft));
      if (!result.success) {
        setError(result.errors.join(" "));
        return;
      }
      setError(null);
      setOpen(false);
    } catch {
      setError(`${label} must be valid JSON.`);
    }
  }

  return (
    <div className="admin-advanced">
      <button type="button" onClick={toggle}>{open ? "Close Advanced JSON" : "Advanced JSON"}</button>
      {open && (
        <>
          <textarea aria-label={`${label} Advanced JSON`} rows={12} value={draft} onChange={(event) => setDraft(event.target.value)} spellCheck={false} />
          {error && <p className="admin-error" role="alert">{error}</p>}
          <button type="button" onClick={apply}>Apply JSON</button>
        </>
      )}
    </div>
  );
}

import React from "react";
