import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

// ── Error / Validation ─────────────────────────────────────────────────────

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
  if (!errors || errors.length === 0) return null;
  return (
    <div className="admin-error" role="alert">
      <strong>Fix these issues before saving:</strong>
      <ul>{errors.map((message) => <li key={message}>{message}</li>)}</ul>
    </div>
  );
}

export function FieldError({ error }) {
  if (!error) return null;
  return <p className="admin-field-error" role="alert" aria-live="polite">{error}</p>;
}

// ── Confirm Dialog ─────────────────────────────────────────────────────────

export function ConfirmDialog({ title, description, confirmLabel = "Confirm", confirmVariant = "default", onConfirm, onCancel }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="admin-dialog" onCancel={onCancel}>
      <div className="admin-dialog-inner">
        <h3 className="admin-dialog-title">{title}</h3>
        {description && <p className="admin-dialog-desc">{description}</p>}
        <div className="admin-dialog-actions">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button type="button" className={confirmVariant === "danger" ? "admin-danger-button" : ""} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}

// ── Form Skeleton ──────────────────────────────────────────────────────────

export function FormSkeleton({ rows = 4 }) {
  return (
    <div className="admin-form-skeleton" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{ display: "grid", gap: "0.35rem" }}>
          <div className="skeleton" style={{ width: `${30 + (i % 3) * 10}%`, height: "11px" }} />
          <div className="skeleton" style={{ height: "34px" }} />
        </div>
      ))}
    </div>
  );
}

// ── Toast Notification ─────────────────────────────────────────────────────

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timers = useRef({});

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current[id]);
    delete timers.current[id];
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback((message, variant = "success") => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, message, variant }]);
    timers.current[id] = setTimeout(() => dismiss(id), 4000);
  }, [dismiss]);

  return (
    <ToastContext.Provider value={addToast}>
      {children}
      <div className="admin-toast-stack" role="log" aria-live="polite" aria-atomic="false">
        {toasts.map((t) => (
          <div key={t.id} className={`admin-toast admin-toast--${t.variant}`} role="status">
            <span>{t.message}</span>
            <button
              className="admin-toast-close"
              aria-label="Dismiss"
              onClick={() => dismiss(t.id)}
            >×</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useToast() { return useContext(ToastContext); }

// ── Navigation Guard ───────────────────────────────────────────────────────

// eslint-disable-next-line react-refresh/only-export-components
export function useNavigationGuard(isDirty, onNavigate) {
  const [pendingPath, setPendingPath] = useState(null);

  useEffect(() => {
    if (!isDirty) return;
    const handler = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const navigate = useCallback((path) => {
    if (isDirty) setPendingPath(path);
    else onNavigate(path);
  }, [isDirty, onNavigate]);

  const confirmLeave = useCallback(() => {
    if (pendingPath) { onNavigate(pendingPath); setPendingPath(null); }
  }, [pendingPath, onNavigate]);

  const cancelLeave = useCallback(() => setPendingPath(null), []);

  return { navigate, pendingPath, confirmLeave, cancelLeave };
}

// ── Status Badge ───────────────────────────────────────────────────────────

const STATUS_BADGE_MAP = {
  DRAFT:      { label: "Draft",      cls: "badge--draft" },
  PUBLISHED:  { label: "Published",  cls: "badge--published" },
  UNLISTED:   { label: "Unlisted",   cls: "badge--unlisted" },
  ARCHIVED:   { label: "Archived",   cls: "badge--archived" },
  READY:      { label: "Ready",      cls: "badge--ready" },
  PROCESSING: { label: "Processing", cls: "badge--processing" },
  PENDING:    { label: "Pending",    cls: "badge--processing" },
  FAILED:     { label: "Failed",     cls: "badge--failed" },
  MODEL:      { label: "Model",      cls: "badge--kind" },
  HDR:        { label: "HDR",        cls: "badge--kind" },
  IMAGE:      { label: "Image",      cls: "badge--kind" },
  OTHER:      { label: "Other",      cls: "badge--kind" },
};

export function StatusBadge({ status }) {
  const { label, cls } = STATUS_BADGE_MAP[status] ?? { label: status ?? "—", cls: "" };
  return <span className={`admin-badge ${cls}`}>{label}</span>;
}

// ── Vector3 Fields ─────────────────────────────────────────────────────────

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

// ── Advanced JSON Editor ───────────────────────────────────────────────────

export function AdvancedJsonEditor({ label, value, onApply }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState(null);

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
