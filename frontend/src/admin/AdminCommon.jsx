import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowDownUp, ArrowUp, ChevronLeft, ChevronRight, HelpCircle, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { applyListControls, filterItems, paginateItems } from "./adminListControls.js";
import { firstFieldWithError, getFieldError } from "./adminFieldErrors.js";
import { Tooltip } from "../components/ui/Tooltip";

// eslint-disable-next-line react-refresh/only-export-components
export { getFieldError };

// ── Error / Validation ─────────────────────────────────────────────────────

export function AdminError({ error }) {
  const { t } = useTranslation("common");
  // Two validation-error shapes coexist in the API: a flat `validationErrors`
  // array (publish-gate checks in assetService/productLifecycle/etc.) and Zod's
  // `.flatten()` shape from validateBody — `{ formErrors, fieldErrors }` — used
  // by the account/organization create+update routes. formErrors are
  // non-field-specific messages; fieldErrors are surfaced per-field via
  // <FieldError>/getFieldError below rather than repeated here.
  const validationErrors = error.details?.validationErrors;
  const formErrors = error.details?.formErrors;
  return (
    <div className="admin-error" role="alert">
      <div>{error.message}</div>
      {error.requestId && <div>{t("error.requestIdLabel")} <code>{error.requestId}</code></div>}
      {Array.isArray(validationErrors) && validationErrors.length > 0 && (
        <ul>{validationErrors.map((message) => <li key={message}>{message}</li>)}</ul>
      )}
      {Array.isArray(formErrors) && formErrors.length > 0 && (
        <ul>{formErrors.map((message) => <li key={message}>{message}</li>)}</ul>
      )}
    </div>
  );
}

// After a failed submit, move focus to the first field with a server-side
// validation error so the user lands where they need to fix it. `fields` is
// an ordered array of `{ field, ref }` matching the form's visual field order.
// eslint-disable-next-line react-refresh/only-export-components
export function useFocusFirstFieldError(error, fields) {
  useEffect(() => {
    const target = firstFieldWithError(error, fields.map((f) => f.field));
    if (!target) return;
    fields.find((f) => f.field === target)?.ref.current?.focus();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- fields is a fresh array of stable refs each render; only re-run when the error itself changes
  }, [error]);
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

// Reference-counted so nested locks (e.g. a confirm modal opened from inside
// another modal) don't restore scroll while an outer lock is still active.
let scrollLockDepth = 0;
let scrollLockRestore = null;

// eslint-disable-next-line react-refresh/only-export-components
export function useBodyScrollLock(active = true) {
  useEffect(() => {
    if (!active) return undefined;
    if (scrollLockDepth === 0) {
      const scrollY = window.scrollY;
      const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
      const style = document.body.style;
      scrollLockRestore = {
        overflow: style.overflow,
        position: style.position,
        top: style.top,
        left: style.left,
        right: style.right,
        width: style.width,
        paddingRight: style.paddingRight,
        scrollY,
      };
      style.overflow = "hidden";
      style.position = "fixed";
      style.top = `-${scrollY}px`;
      style.left = "0";
      style.right = scrollbarWidth > 0 ? `${scrollbarWidth}px` : "0";
      style.width = "auto";
    }
    scrollLockDepth += 1;

    return () => {
      scrollLockDepth -= 1;
      if (scrollLockDepth === 0 && scrollLockRestore) {
        const style = document.body.style;
        const saved = scrollLockRestore;
        style.overflow = saved.overflow;
        style.position = saved.position;
        style.top = saved.top;
        style.left = saved.left;
        style.right = saved.right;
        style.width = saved.width;
        style.paddingRight = saved.paddingRight;
        window.scrollTo(0, saved.scrollY);
        scrollLockRestore = null;
      }
    };
  }, [active]);
}

// ── Modal ──────────────────────────────────────────────────────────────────
// The single admin modal primitive. Portals to <body> so the background can be
// marked `inert`; traps focus, restores focus to the trigger on close, locks
// body scroll, closes on Esc/backdrop, and labels itself via aria-labelledby.
// All admin dialogs/popups (ConfirmDialog, create/edit modals) build on this.

const MODAL_FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Ref-counted so nested modals only un-inert the shell once the last closes.
let modalInertDepth = 0;

function getFocusable(root) {
  if (!root) return [];
  return Array.from(root.querySelectorAll(MODAL_FOCUSABLE)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

export function Modal({
  title,
  size = "sm",
  variant = "dialog",
  layout = "managed",
  onClose,
  dismissable = true,
  showCloseButton = true,
  initialFocusRef,
  headerActions,
  footer,
  className = "",
  overlayClassName = "",
  children,
}) {
  const { t } = useTranslation("common");
  const dialogRef = useRef(null);
  const previouslyFocused = useRef(null);
  const titleId = useId();

  useBodyScrollLock(true);

  // Mark the app shell inert while a modal is open; restore focus on close.
  useEffect(() => {
    previouslyFocused.current = document.activeElement;
    const shell = document.querySelector(".admin-shell");
    if (shell && modalInertDepth === 0) shell.setAttribute("inert", "");
    if (shell) modalInertDepth += 1;

    return () => {
      if (shell) {
        modalInertDepth = Math.max(0, modalInertDepth - 1);
        if (modalInertDepth === 0) shell.removeAttribute("inert");
      }
      const trigger = previouslyFocused.current;
      if (trigger && typeof trigger.focus === "function") trigger.focus();
    };
  }, []);

  // Initial focus — respect a child's autoFocus, then initialFocusRef, then the
  // first focusable element.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (dialog.contains(document.activeElement) && document.activeElement !== dialog) return;
    const target = initialFocusRef?.current ?? getFocusable(dialog)[0] ?? dialog;
    target?.focus?.();
  }, [initialFocusRef]);

  function handleKeyDown(event) {
    if (event.key === "Escape") {
      if (dismissable) {
        event.stopPropagation();
        onClose?.();
      }
      return;
    }
    if (event.key !== "Tab") return;
    const focusables = getFocusable(dialogRef.current);
    if (focusables.length === 0) {
      event.preventDefault();
      dialogRef.current?.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || !dialogRef.current.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !dialogRef.current.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  function handleBackdropPointerDown(event) {
    if (dismissable && event.target === event.currentTarget) onClose?.();
  }

  const showHeader = Boolean(title || headerActions || (dismissable && showCloseButton));

  // "bare": no .admin-dialog box (border/bg/shadow) — used by overlays that own
  // their entire look (image lightbox, the corner-anchored shortcut panel).
  // Caller's overlayClassName supplies positioning/background/z-index; Modal
  // still supplies portal + focus-trap + Esc + scroll-lock + inert + return-focus.
  if (variant === "bare") {
    return createPortal(
      <div className={overlayClassName} onMouseDown={handleBackdropPointerDown} onKeyDown={handleKeyDown}>
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={className}>
          {children}
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div
      className={`admin-modal-overlay${overlayClassName ? ` ${overlayClassName}` : ""}`}
      onMouseDown={handleBackdropPointerDown}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        className={`admin-dialog admin-modal${size === "wide" ? " admin-dialog--wide" : ""}${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={layout === "raw" ? title : undefined}
        aria-labelledby={layout === "managed" && title ? titleId : undefined}
        tabIndex={-1}
      >
        {layout === "raw" ? (
          children
        ) : (
          <div className="admin-dialog-inner admin-modal-shell">
            {showHeader && (
              <div className="admin-dialog-header">
                <div>{title && <h2 id={titleId} className="admin-dialog-title">{title}</h2>}</div>
                {(headerActions || (dismissable && showCloseButton)) && (
                  <div className="admin-asset-dialog__header-actions">
                    {headerActions}
                    {dismissable && showCloseButton && (
                      <button
                        type="button"
                        className="admin-dialog-close admin-dialog-close--bare"
                        aria-label={t("actions.close")}
                        onClick={() => onClose?.()}
                      >
                        <X size={18} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="admin-modal-body">{children}</div>
            {footer && <div className="admin-dialog-actions">{footer}</div>}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

// ── Confirm Dialog ─────────────────────────────────────────────────────────

export function ConfirmDialog({ title, description, confirmLabel, confirmVariant = "default", onConfirm, onCancel, children }) {
  const { t } = useTranslation("common");
  return (
    <Modal
      title={title}
      size="sm"
      onClose={onCancel}
      showCloseButton={false}
      footer={
        <>
          <button type="button" onClick={onCancel}>{t("actions.cancel")}</button>
          <button type="button" className={confirmVariant === "danger" ? "admin-danger-button" : ""} onClick={onConfirm}>
            {confirmLabel ?? t("actions.confirm")}
          </button>
        </>
      }
    >
      {description && <p className="admin-dialog-desc">{description}</p>}
      {children}
    </Modal>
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
const TOAST_DURATION_MS = 4000;
const MAX_VISIBLE_TOASTS = 4;

export function ToastProvider({ children }) {
  const { t } = useTranslation("common");
  const [toasts, setToasts] = useState([]);
  const timers = useRef({});

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current[id]);
    delete timers.current[id];
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const schedule = useCallback((id) => {
    clearTimeout(timers.current[id]);
    timers.current[id] = setTimeout(() => dismiss(id), TOAST_DURATION_MS);
  }, [dismiss]);

  const addToast = useCallback((message, variant = "success") => {
    const id = crypto.randomUUID();
    setToasts((prev) => {
      const next = [...prev, { id, message, variant }];
      // Cap the stack so a burst of actions doesn't pile up unreadable toasts;
      // drop the oldest (and its timer) to make room for the new one.
      if (next.length > MAX_VISIBLE_TOASTS) {
        const [oldest, ...rest] = next;
        clearTimeout(timers.current[oldest.id]);
        delete timers.current[oldest.id];
        return rest;
      }
      return next;
    });
    schedule(id);
  }, [schedule]);

  return (
    <ToastContext.Provider value={addToast}>
      {children}
      <div className="admin-toast-stack" role="log" aria-live="polite" aria-atomic="false">
        {toasts.map((toastItem) => (
          <div
            key={toastItem.id}
            className={`admin-toast admin-toast--${toastItem.variant}`}
            onMouseEnter={() => clearTimeout(timers.current[toastItem.id])}
            onMouseLeave={() => schedule(toastItem.id)}
          >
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

// A compact icon-only prev/next pair for toolbars where a search box already
// sits next to it (Products, Audit) — distinct from <Pagination> above, which
// is a labeled block placed under a table. Keeping both instead of forcing one
// visual style avoids a blind layout change in a context with no browser to
// verify against; this only removes the duplicate hand-rolled JSX between
// ProductListPage and AuditPage.
export function CompactPager({ hasPrev, hasNext, onPrev, onNext, disabled = false, previousLabel, nextLabel }) {
  const { t } = useTranslation("common");
  return (
    <div className="admin-audit-pager">
      <button
        type="button"
        className="admin-assets-button admin-assets-button--icon"
        aria-label={previousLabel ?? t("pagination.previousPage")}
        title={previousLabel ?? t("pagination.previousPage")}
        disabled={disabled || !hasPrev}
        onClick={onPrev}
      >
        <ChevronLeft size={15} />
      </button>
      <button
        type="button"
        className="admin-assets-button admin-assets-button--icon"
        aria-label={nextLabel ?? t("pagination.nextPage")}
        title={nextLabel ?? t("pagination.nextPage")}
        disabled={disabled || !hasNext}
        onClick={onNext}
      >
        <ChevronRight size={15} />
      </button>
    </div>
  );
}

// ── SortableHeader ─────────────────────────────────────────────────────────
// A single <th> sort toggle used by every admin list table. `directionLabels`
// lets a caller show column-specific text (e.g. "Oldest first"/"Newest first"
// for a date column) instead of the generic A-Z/Z-A default.

export function SortableHeader({ label, column, sort, onToggle, directionLabels }) {
  const { t } = useTranslation("common");
  const active = sort.key === column;
  const direction = active ? sort.direction : null;
  const SortIcon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowDownUp;
  const ascLabel = directionLabels?.asc ?? t("sortHeader.ascLabel");
  const descLabel = directionLabels?.desc ?? t("sortHeader.descLabel");
  const directionText = direction === "asc" ? ascLabel : direction === "desc" ? descLabel : null;
  const title = active ? `${label}: ${directionText}` : t("sortHeader.noneTitle", { label });

  return (
    <th aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none"}>
      <button
        type="button"
        className={`admin-table-sort${active ? " admin-table-sort--active" : ""}`}
        aria-pressed={active}
        title={title}
        onClick={() => onToggle(column)}
      >
        <span className="admin-table-sort__label">{label}</span>
        <span className="admin-table-sort__state">
          {directionText && <span className="admin-table-sort__direction">{directionText}</span>}
          <SortIcon size={14} aria-hidden="true" />
        </span>
      </button>
    </th>
  );
}

// ── EmptyState ─────────────────────────────────────────────────────────────
// Full-page "you have nothing yet" state: icon + title + optional description
// + optional call-to-action. For "no results match this filter" within an
// otherwise non-empty list, a plain muted <p> remains the right call — this is
// for the genuinely empty case where guiding the user to a first action matters.

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="admin-empty-state">
      {Icon && <Icon size={40} aria-hidden="true" />}
      {title && <p>{title}</p>}
      {description && <small>{description}</small>}
      {action}
    </div>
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
    // Only the global '?' toggle lives here now — Escape-to-close is handled by
    // <Modal> itself once the panel is open (see handleKeyDown in Modal above).
    const handler = (e) => {
      if (
        e.key === "?" && !e.ctrlKey && !e.metaKey &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)
      ) {
        setOpen((o) => !o);
      }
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
        <Modal
          variant="bare"
          title={t("shortcuts.trigger")}
          onClose={() => setOpen(false)}
          overlayClassName="admin-shortcut-overlay"
          className="admin-shortcut-panel"
        >
          <div className="admin-shortcut-header">
            <strong>{t("shortcuts.panelTitle")}</strong>
            <button type="button" aria-label={t("actions.close")} onClick={() => setOpen(false)}>×</button>
          </div>
          <ul className="admin-shortcut-list">
            {SHORTCUTS.map((s) => (
              <li key={s.key}><kbd className="admin-kbd">{s.key}</kbd><span>{s.desc}</span></li>
            ))}
          </ul>
        </Modal>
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
