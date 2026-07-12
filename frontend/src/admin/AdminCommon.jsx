import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { HelpCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { applyListControls, filterItems, paginateItems } from "./adminListControls.js";
import { Tooltip } from "../components/ui/Tooltip";

// ── Error / Validation ─────────────────────────────────────────────────────

export function AdminError({ error }) {
  const { t } = useTranslation("common");
  const validationErrors = error.details?.validationErrors;
  return (
    <div className="admin-error" role="alert">
      <div>{error.message}</div>
      {error.requestId && <div>{t("error.requestIdLabel")} <code>{error.requestId}</code></div>}
      {Array.isArray(validationErrors) && validationErrors.length > 0 && (
        <ul>{validationErrors.map((message) => <li key={message}>{message}</li>)}</ul>
      )}
    </div>
  );
}

export function ValidationSummary({ errors }) {
  const { t } = useTranslation("common");
  if (!errors || errors.length === 0) return null;
  return (
    <div className="admin-error" role="alert">
      <strong>{t("validation.fixIssues")}</strong>
      <ul>{errors.map((message) => <li key={message}>{message}</li>)}</ul>
    </div>
  );
}

export function FieldError({ error }) {
  if (!error) return null;
  return <p className="admin-field-error" role="alert" aria-live="polite">{error}</p>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useBodyScrollLock(active = true) {
  useEffect(() => {
    if (!active) return undefined;
    const previousOverflow = document.body.style.overflow;
    const previousPosition = document.body.style.position;
    const previousTop = document.body.style.top;
    const previousLeft = document.body.style.left;
    const previousRight = document.body.style.right;
    const previousWidth = document.body.style.width;
    const previousPaddingRight = document.body.style.paddingRight;
    const scrollY = window.scrollY;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.left = "0";
    document.body.style.right = scrollbarWidth > 0 ? `${scrollbarWidth}px` : "0";
    document.body.style.width = "auto";

    return () => {
      document.body.style.overflow = previousOverflow;
      document.body.style.position = previousPosition;
      document.body.style.top = previousTop;
      document.body.style.left = previousLeft;
      document.body.style.right = previousRight;
      document.body.style.width = previousWidth;
      document.body.style.paddingRight = previousPaddingRight;
      window.scrollTo(0, scrollY);
    };
  }, [active]);
}

// ── Confirm Dialog ─────────────────────────────────────────────────────────

export function ConfirmDialog({ title, description, confirmLabel, confirmVariant = "default", onConfirm, onCancel, children }) {
  const { t } = useTranslation("common");
  const ref = useRef(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="admin-dialog" onCancel={onCancel}>
      <div className="admin-dialog-inner">
        <h3 className="admin-dialog-title">{title}</h3>
        {description && <p className="admin-dialog-desc">{description}</p>}
        {children}
        <div className="admin-dialog-actions">
          <button type="button" onClick={onCancel}>{t("actions.cancel")}</button>
          <button type="button" className={confirmVariant === "danger" ? "admin-danger-button" : ""} onClick={onConfirm}>
            {confirmLabel ?? t("actions.confirm")}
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
  const { t } = useTranslation("common");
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
        {toasts.map((toastItem) => (
          <div key={toastItem.id} className={`admin-toast admin-toast--${toastItem.variant}`} role="status">
            <span>{toastItem.message}</span>
            <button
              className="admin-toast-close"
              aria-label={t("actions.dismiss")}
              onClick={() => dismiss(toastItem.id)}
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

// ── List Filter ────────────────────────────────────────────────────────────

// eslint-disable-next-line react-refresh/only-export-components
export function useListFilter(items, { searchFields, filterField = null }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("ALL");
  const filtered = useMemo(() => {
    return filterItems(items, { searchFields, filterField, query, filter });
  }, [items, query, filter, searchFields, filterField]);
  return { query, setQuery, filter, setFilter, filtered };
}

// eslint-disable-next-line react-refresh/only-export-components
export function useListControls(items, options) {
  const [query, setQuery] = useState(options.initialQuery ?? "");
  const [filters, setFilters] = useState(options.initialFilters ?? {});
  const [sort, setSort] = useState(options.initialSort ?? { key: null, direction: "asc" });

  const filtered = useMemo(
    () => applyListControls(items, { ...options, query, filters, sort }),
    [items, options, query, filters, sort],
  );

  const updateFilter = useCallback((key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
  }, []);

  const toggleSort = useCallback((key) => {
    setSort((current) => {
      if (current.key !== key) return { key, direction: "asc" };
      if (current.direction === "asc") return { key, direction: "desc" };
      return { key: null, direction: "asc" };
    });
  }, []);

  return { query, setQuery, filters, setFilters, updateFilter, sort, setSort, toggleSort, filtered };
}

export function ListToolbar({ query, onQuery, filter, onFilter, filterOptions, placeholder, children }) {
  const { t } = useTranslation("common");
  return (
    <div className="admin-list-toolbar">
      <input
        className="admin-list-search"
        type="search"
        placeholder={placeholder ?? t("list.defaultSearchPlaceholder")}
        value={query}
        onChange={(e) => onQuery(e.target.value)}
      />
      {filterOptions && (
        <select className="admin-select" value={filter} onChange={(e) => onFilter(e.target.value)}>
          <option value="ALL">{t("list.allOption")}</option>
          {filterOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
      {children}
    </div>
  );
}

// ── Pagination ─────────────────────────────────────────────────────────────

// eslint-disable-next-line react-refresh/only-export-components
export function usePagination(items, pageSize = 20) {
  const [page, setPage] = useState(0);
  const { page: clampedPage, pageCount, pageItems } = useMemo(
    () => paginateItems(items, pageSize, page),
    [items, pageSize, page],
  );
  const goTo = useCallback((p) => {
    setPage(Math.max(0, Math.min(p, pageCount - 1)));
  }, [pageCount]);
  return { page: clampedPage, pageCount, pageItems, goTo };
}

export function Pagination({ page, pageCount, total, pageSize = 20, goTo }) {
  const { t } = useTranslation("common");
  const start = total === 0 ? 0 : page * pageSize + 1;
  const end = total != null ? Math.min((page + 1) * pageSize, total) : Math.min((page + 1) * pageSize, pageCount * pageSize);
  const totalDisplay = total ?? pageCount * pageSize;
  const label = totalDisplay === 0
    ? t("pagination.noItems")
    : pageCount <= 1
      ? t("pagination.showingAll", { count: totalDisplay })
      : t("pagination.rangeOfTotal", { start, end, total: totalDisplay });

  return (
    <nav className="admin-pagination" role="navigation" aria-label={t("pagination.ariaLabel")}>
      <button
        type="button"
        aria-label={t("pagination.previousPage")}
        aria-disabled={page === 0}
        disabled={page === 0}
        onClick={() => goTo(page - 1)}
      >
        {t("pagination.prev")}
      </button>
      <span aria-live="polite" aria-atomic="true">{label}</span>
      <button
        type="button"
        aria-label={t("pagination.nextPage")}
        aria-disabled={page >= pageCount - 1}
        disabled={page >= pageCount - 1}
        onClick={() => goTo(page + 1)}
      >
        {t("pagination.next")}
      </button>
    </nav>
  );
}

// ── CollapsibleSection ─────────────────────────────────────────────────────

export function CollapsibleSection({ title, badge, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="admin-collapsible-section">
      <button
        type="button"
        className="admin-collapsible-section-header"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span className="admin-collapsible-chevron">{open ? "▾" : "▸"}</span>
        <span className="admin-collapsible-title">{title}</span>
        {badge != null && <span className="admin-collapsible-badge">{badge}</span>}
      </button>
      {open && <div className="admin-collapsible-body">{children}</div>}
    </div>
  );
}

// ── useDragReorder ─────────────────────────────────────────────────────────

// eslint-disable-next-line react-refresh/only-export-components
export function useDragReorder(items, setItems) {
  const dragIndex = useRef(null);
  const onDragStart = (i) => (e) => { dragIndex.current = i; e.dataTransfer.effectAllowed = "move"; };
  const onDragOver  = () => (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; };
  const onDrop = (i) => (e) => {
    e.preventDefault();
    const from = dragIndex.current;
    if (from === null || from === i) return;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(i, 0, moved);
    setItems(next);
    dragIndex.current = null;
  };
  const dragHandleProps = (i) => ({
    draggable: true,
    onDragStart: onDragStart(i),
    onDragOver: onDragOver(),
    onDrop: onDrop(i),
  });
  return { dragHandleProps };
}

// ── useDraftRecovery ───────────────────────────────────────────────────────

const DRAFT_PREFIX = "admin_draft_";

// eslint-disable-next-line react-refresh/only-export-components
export function useDraftRecovery(key) {
  const storageKey = `${DRAFT_PREFIX}${key}`;
  const save = useCallback((form) => {
    try { localStorage.setItem(storageKey, JSON.stringify({ ts: Date.now(), form })); }
    catch { return; }
  }, [storageKey]);
  const clear = useCallback(() => {
    try { localStorage.removeItem(storageKey); }
    catch { return; }
  }, [storageKey]);
  const load = useCallback(() => {
    try { const raw = localStorage.getItem(storageKey); return raw ? JSON.parse(raw) : null; }
    catch { return null; }
  }, [storageKey]);
  return { save, clear, load };
}

// ── InfoHint ───────────────────────────────────────────────────────────────
// A small "(?)" icon that shows a rich explanation on hover/focus, for
// controls whose effect isn't obvious from their label alone (a native
// `title` on a <select>/<input> is inconsistent across browsers).

export function InfoHint({ text }) {
  if (!text) return null;
  return (
    <Tooltip content={text}>
      <span
        className="admin-info-hint"
        tabIndex={0}
        role="img"
        aria-label={text}
        // Often placed inside a <label> next to a checkbox/select — swallow
        // clicks so hovering/tapping the hint never toggles the control it's
        // explaining.
        onClick={(event) => { event.preventDefault(); event.stopPropagation(); }}
        onMouseDown={(event) => event.preventDefault()}
      >
        <HelpCircle size={13} aria-hidden="true" />
      </span>
    </Tooltip>
  );
}

// ── ShortcutHelp ───────────────────────────────────────────────────────────

export function ShortcutHelp({ shortcuts } = {}) {
  const { t } = useTranslation("common");
  const SHORTCUTS = shortcuts ?? [
    { key: "?", desc: t("shortcuts.toggleHelp") },
    { key: "Escape", desc: t("shortcuts.closeDialog") },
  ];
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const handler = (e) => {
      if (
        e.key === "?" && !e.ctrlKey && !e.metaKey &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)
      ) {
        setOpen((o) => !o);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  return (
    <>
      <button
        className="admin-shortcut-trigger"
        aria-label={t("shortcuts.trigger")}
        onClick={() => setOpen((o) => !o)}
        type="button"
      >?</button>
      {open && (
        <div className="admin-shortcut-overlay" role="dialog" aria-label={t("shortcuts.trigger")}>
          <div className="admin-shortcut-panel">
            <div className="admin-shortcut-header">
              <strong>{t("shortcuts.panelTitle")}</strong>
              <button type="button" aria-label={t("actions.close")} onClick={() => setOpen(false)}>×</button>
            </div>
            <ul className="admin-shortcut-list">
              {SHORTCUTS.map((s) => (
                <li key={s.key}><kbd className="admin-kbd">{s.key}</kbd><span>{s.desc}</span></li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

// ── Status Badge ───────────────────────────────────────────────────────────

const STATUS_BADGE_MAP = {
  DRAFT:      { i18nKey: "status.DRAFT",      cls: "badge--draft" },
  PUBLIC:     { i18nKey: "status.PUBLIC",     cls: "badge--ready" },
  PUBLISHED:  { i18nKey: "status.PUBLISHED",  cls: "badge--published" },
  UNLISTED:   { i18nKey: "status.UNLISTED",   cls: "badge--unlisted" },
  ARCHIVED:   { i18nKey: "status.ARCHIVED",   cls: "badge--archived" },
  READY:      { i18nKey: "status.READY",      cls: "badge--ready" },
  SUCCESS:    { i18nKey: "status.SUCCESS",    cls: "badge--ready" },
  PROCESSING: { i18nKey: "status.PROCESSING", cls: "badge--processing" },
  PENDING:    { i18nKey: "status.PENDING",    cls: "badge--processing" },
  FAILED:     { i18nKey: "status.FAILED",     cls: "badge--failed" },
  FAILURE:    { i18nKey: "status.FAILURE",    cls: "badge--failed" },
  MODEL:      { i18nKey: "assetKind.MODEL",   cls: "badge--kind-model" },
  HDR:        { i18nKey: "assetKind.HDR",     cls: "badge--kind-hdr" },
  IMAGE:      { i18nKey: "assetKind.IMAGE",   cls: "badge--kind-image" },
  OTHER:      { i18nKey: "assetKind.OTHER",   cls: "badge--kind-other" },
  ACTIVE:     { i18nKey: "status.ACTIVE",     cls: "badge--ready" },
  DISABLED:   { i18nKey: "status.DISABLED",   cls: "badge--archived" },
  LOCKED:     { i18nKey: "status.LOCKED",     cls: "badge--failed" },
  PENDING_PASSWORD_CHANGE: { i18nKey: "status.PENDING_PASSWORD_CHANGE", cls: "badge--processing" },
  SUBMITTED:  { i18nKey: "status.SUBMITTED",  cls: "badge--processing" },
  STALE:      { i18nKey: "status.STALE",      cls: "badge--archived" },
  REJECTED:   { i18nKey: "status.REJECTED",   cls: "badge--failed" },
  CANCELED:   { i18nKey: "status.CANCELED",   cls: "badge--archived" },
};

export function StatusBadge({ status }) {
  const { t } = useTranslation("common");
  const entry = STATUS_BADGE_MAP[status];
  const label = entry ? t(entry.i18nKey, { defaultValue: status }) : (status ?? "—");
  return <span className={`admin-badge ${entry?.cls ?? ""}`}>{label}</span>;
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
  const { t } = useTranslation("common");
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
      setError(t("advancedJson.invalid", { label }));
    }
  }

  return (
    <div className="admin-advanced">
      <button type="button" onClick={toggle}>{open ? t("advancedJson.close") : t("advancedJson.open")}</button>
      {open && (
        <>
          <textarea aria-label={`${label} Advanced JSON`} rows={12} value={draft} onChange={(event) => setDraft(event.target.value)} spellCheck={false} />
          {error && <p className="admin-error" role="alert">{error}</p>}
          <button type="button" onClick={apply}>{t("advancedJson.apply")}</button>
        </>
      )}
    </div>
  );
}
