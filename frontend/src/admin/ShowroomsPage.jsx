import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  Copy,
  EyeOff,
  Filter,
  Globe2,
  Monitor,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Undo2,
} from "lucide-react";
import {
  AdminError,
  ConfirmDialog,
  StatusBadge,
  useToast,
} from "./AdminCommon";
import { createShowroom, deleteShowroom, duplicateShowroom, loadAdminShowrooms, setShowroomStatus } from "./adminApi";

// Lifecycle transitions offered per current status, mirroring the backend
// allow-list in showroomService.transitionShowroomStatus. `confirm` copy is set
// for transitions that take a showroom offline.
function statusActions(status) {
  switch (status) {
    case "PUBLISHED":
      return [
        { status: "UNLISTED", label: "Unlisted", aria: "Unlist showroom", Icon: EyeOff },
        { status: "DRAFT", label: "Unpublished", aria: "Unpublish to draft", Icon: Undo2, confirm: "no longer be public" },
        { status: "ARCHIVED", label: "Archived", aria: "Archive showroom", Icon: Archive, confirm: "be archived and taken offline" },
      ];
    case "UNLISTED":
      return [
        { status: "PUBLISHED", label: "Published", aria: "Relist showroom", Icon: Globe2 },
        { status: "DRAFT", label: "Unpublished", aria: "Unpublish to draft", Icon: Undo2, confirm: "no longer be public" },
        { status: "ARCHIVED", label: "Archived", aria: "Archive showroom", Icon: Archive, confirm: "be archived and taken offline" },
      ];
    case "DRAFT":
      return [
        { status: "ARCHIVED", label: "Archived", aria: "Archive showroom", Icon: Archive, confirm: "be archived" },
      ];
    case "ARCHIVED":
      return [
        { status: "DRAFT", label: "Restored to draft", aria: "Restore to draft", Icon: RotateCcw },
      ];
    default:
      return [];
  }
}

const PAGE_SIZE = 20;

const SHOWROOM_STATUS_OPTIONS = [
  { value: "DRAFT",     label: "Draft" },
  { value: "PUBLISHED", label: "Published" },
  { value: "UNLISTED",  label: "Unlisted" },
  { value: "ARCHIVED",  label: "Archived" },
];

const SHOWROOM_SPACE_TYPE_OPTIONS = [
  { value: "INFINITE_STUDIO", label: "Infinite studio" },
  { value: "BOUNDED_ROOM",    label: "Bounded room" },
  { value: "TEMPLATE",        label: "Template" },
];

export function ShowroomsPage({ adminApiKey, onNavigate, search }) {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loadedKey, setLoadedKey] = useState(null);
  const [error, setError] = useState(null);
  const [actionId, setActionId] = useState(null);
  const [actionErrors, setActionErrors] = useState({});
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [statusTarget, setStatusTarget] = useState(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [query, setQuery] = useState("");
  const toast = useToast();

  const params = useMemo(() => new URLSearchParams(search), [search]);
  const statusFilter = params.get("status") ?? "";
  const spaceTypeFilter = params.get("spaceType") ?? "";
  const offset = Math.max(0, Number(params.get("offset") ?? 0));
  const loading = loadedKey !== search;

  useEffect(() => {
    const controller = new AbortController();
    loadAdminShowrooms(adminApiKey, {
      limit: PAGE_SIZE,
      offset,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(spaceTypeFilter ? { spaceType: spaceTypeFilter } : {}),
      signal: controller.signal,
    })
      .then((body) => {
        setItems(body.data ?? []);
        setTotal(body.total ?? 0);
        setLoadedKey(search);
        setError(null);
        setActionErrors({});
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setError(err);
          setLoadedKey(search);
        }
      });
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- offset/statusFilter/spaceTypeFilter are derived from search; search dep is authoritative
  }, [adminApiKey, search]);

  // Client-side search within current page; server always returns updatedAt desc.
  const displayed = useMemo(() => {
    if (!query.trim()) return items;
    const q = query.trim().toLowerCase();
    return items.filter(
      (item) =>
        (item.name ?? "").toLowerCase().includes(q) ||
        (item.slug ?? "").toLowerCase().includes(q) ||
        (item.id ?? "").toLowerCase().includes(q),
    );
  }, [items, query]);

  function updateServerFilter(name, value) {
    const next = new URLSearchParams(search);
    if (value) next.set(name, value); else next.delete(name);
    next.delete("offset");
    onNavigate(`/admin/showrooms${next.size ? `?${next}` : ""}`);
  }

  function paginate(newOffset) {
    const next = new URLSearchParams(search);
    if (newOffset > 0) next.set("offset", String(newOffset)); else next.delete("offset");
    onNavigate(`/admin/showrooms${next.size ? `?${next}` : ""}`);
  }

  const clearFilters = useCallback(() => {
    onNavigate("/admin/showrooms");
  }, [onNavigate]);

  const activeFilterCount = [statusFilter, spaceTypeFilter].filter(Boolean).length;
  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_SIZE < total;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + items.length, total);

  async function createNew(name) {
    setActionId("new");
    setError(null);
    try {
      const showroom = await createShowroom({ name: name.trim() }, adminApiKey);
      onNavigate(`/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`);
    } catch (err) {
      setError(err);
      setActionId(null);
    }
  }

  async function duplicate(item) {
    setActionId(item.id);
    setActionErrors((current) => ({ ...current, [item.id]: null }));
    try {
      await duplicateShowroom(item.id, `Copy of ${item.name}`, adminApiKey);
      // Reload to reflect server sort order rather than prepending optimistically.
      const next = new URLSearchParams(search);
      onNavigate(`/admin/showrooms${next.size ? `?${next}` : ""}`);
      toast?.(`Duplicated "${item.name}".`);
    } catch (err) {
      setActionErrors((current) => ({ ...current, [item.id]: err }));
    } finally {
      setActionId(null);
    }
  }

  async function lifecycle(item, action) {
    setActionId(item.id);
    setActionErrors((current) => ({ ...current, [item.id]: null }));
    try {
      const updated = await setShowroomStatus(item.id, action.status, adminApiKey);
      setItems((current) => current.map((entry) =>
        entry.id === item.id ? { ...entry, status: updated.status, publishedAt: updated.publishedAt } : entry,
      ));
      toast?.(`${action.label} "${item.name}".`);
    } catch (err) {
      setActionErrors((current) => ({ ...current, [item.id]: err }));
    } finally {
      setActionId(null);
    }
  }

  function runLifecycle(item, action) {
    if (action.confirm) {
      setStatusTarget({ item, action });
      return;
    }
    lifecycle(item, action);
  }

  async function confirmStatusChange() {
    if (!statusTarget) return;
    const { item, action } = statusTarget;
    setStatusTarget(null);
    await lifecycle(item, action);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setActionId(target.id);
    setActionErrors((current) => ({ ...current, [target.id]: null }));
    try {
      await deleteShowroom(target.id, adminApiKey);
      setItems((current) => current.filter((entry) => entry.id !== target.id));
      setTotal((t) => Math.max(0, t - 1));
      toast?.(`Deleted "${target.name}".`);
    } catch (err) {
      setActionErrors((current) => ({ ...current, [target.id]: err }));
    } finally {
      setActionId(null);
    }
  }

  const isEmpty = !loading && !error && total === 0 && !statusFilter && !spaceTypeFilter;

  return (
    <section className="admin-card admin-assets-card">
      {deleteTarget && (
        <ConfirmDialog
          title="Delete Showroom"
          description={`Delete "${deleteTarget.name}"? This cannot be undone.`}
          confirmLabel="Delete"
          confirmVariant="danger"
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
      {statusTarget && (
        <ConfirmDialog
          title={statusTarget.action.aria}
          description={`"${statusTarget.item.name}" will ${statusTarget.action.confirm}. You can change it again later.`}
          confirmLabel={statusTarget.action.aria.split(" ")[0]}
          confirmVariant={statusTarget.action.status === "ARCHIVED" ? "danger" : undefined}
          onConfirm={confirmStatusChange}
          onCancel={() => setStatusTarget(null)}
        />
      )}
      {showCreateDialog && (
        <CreateShowroomDialog
          creating={actionId === "new"}
          error={actionId === "new" ? error : null}
          onConfirm={(name) => { setShowCreateDialog(false); createNew(name); }}
          onCancel={() => setShowCreateDialog(false)}
        />
      )}

      {error && actionId !== "new" && <AdminError error={error} />}
      {loading && <p className="admin-muted">Loading showrooms...</p>}

      {isEmpty && (
        <div className="admin-empty-state">
          <Monitor size={40} aria-hidden="true" />
          <p>No showrooms yet.</p>
          <small>A showroom is a space that groups multiple products together.</small>
          <button
            type="button"
            className="admin-assets-button admin-assets-button--primary"
            style={{ marginTop: "1rem" }}
            onClick={() => setShowCreateDialog(true)}
          >
            <Plus size={14} />
            New Showroom
          </button>
        </div>
      )}

      {!isEmpty && (
        <>
          <div className="admin-assets-topbar">
            <label className="admin-assets-toolbar__search">
              <span className="admin-assets-searchbox">
                <Search size={15} />
                <input
                  className="admin-list-search admin-assets-toolbar__search-input"
                  type="search"
                  placeholder="Search by name, slug, or ID (current page)..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </span>
            </label>
            <div className="admin-assets-toolbar__summary" aria-label="Pagination summary">
              <span>{loading ? "…" : `${rangeStart}–${rangeEnd} of ${total}`}</span>
            </div>
            <div className="admin-audit-pager">
              <button
                type="button"
                className="admin-assets-button admin-assets-button--icon"
                aria-label="Previous page"
                title="Previous page"
                disabled={loading || !hasPrev}
                onClick={() => paginate(Math.max(0, offset - PAGE_SIZE))}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className="admin-assets-button admin-assets-button--icon"
                aria-label="Next page"
                title="Next page"
                disabled={loading || !hasNext}
                onClick={() => paginate(offset + PAGE_SIZE)}
              >
                <ChevronRight size={15} />
              </button>
            </div>
            <div className="admin-assets-actions">
              <button
                type="button"
                className="admin-assets-button admin-assets-button--primary"
                disabled={actionId === "new"}
                onClick={() => setShowCreateDialog(true)}
              >
                <Plus size={14} />
                <span className="admin-assets-button__label">{actionId === "new" ? "Creating..." : "New Showroom"}</span>
              </button>
            </div>
          </div>

          <section className="admin-assets-filters" aria-label="Showroom filters">
            <div className="admin-assets-filters__header">
              <strong><Filter size={14} /> Filters</strong>
              <button
                type="button"
                className="admin-assets-filters__clear"
                disabled={activeFilterCount === 0}
                onClick={clearFilters}
              >
                Clear
              </button>
              <span>{activeFilterCount} active</span>
            </div>
            <div className="admin-assets-filters__grid">
              <label className="admin-assets-filter-field">
                <span>Status</span>
                <select className="admin-select" value={statusFilter} onChange={(e) => updateServerFilter("status", e.target.value)}>
                  <option value="">All statuses</option>
                  {SHOWROOM_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>Space type</span>
                <select className="admin-select" value={spaceTypeFilter} onChange={(e) => updateServerFilter("spaceType", e.target.value)}>
                  <option value="">All space types</option>
                  {SHOWROOM_SPACE_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            </div>
          </section>

          {!loading && displayed.length === 0 && (
            <p className="admin-muted">{query.trim() ? "No showrooms match the search on this page." : "No showrooms match filters."}</p>
          )}
          {displayed.length > 0 && (
            <div className="admin-table-wrapper">
              <table className="admin-table admin-assets-table admin-showrooms-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Slug</th>
                    <th>Status</th>
                    <th>Space type</th>
                    <th>Placements</th>
                    <th>Updated</th>
                    <th>Public</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {displayed.map((item) => {
                    const canDelete = ["DRAFT", "ARCHIVED"].includes(item.status);
                    return (
                      <Fragment key={item.id}>
                        <tr className="admin-assets-row">
                          <td className="admin-assets-name-cell">
                            <div className="admin-assets-name-block">
                              <strong>{item.name}</strong>
                              <small>{item.id}</small>
                            </div>
                          </td>
                          <td><code>{item.slug ?? <span className="admin-muted">—</span>}</code></td>
                          <td><StatusBadge status={item.status} /></td>
                          <td><span className="admin-assets-data-pill">{formatSpaceType(item.spaceType)}</span></td>
                          <td>{item.placements?.length ?? 0}</td>
                          <td><span className="admin-assets-data-pill">{formatDate(item.updatedAt)}</span></td>
                          <td>
                            {item.status === "PUBLISHED" ? (
                              <a href={`/showrooms/${encodeURIComponent(item.slug || item.id)}`} target="_blank" rel="noreferrer">Open</a>
                            ) : (
                              <span className="admin-muted">Not public</span>
                            )}
                          </td>
                          <td className="admin-row-actions admin-row-actions--icon">
                            <button
                              type="button"
                              className="admin-assets-button admin-assets-button--primary admin-assets-button--icon"
                              aria-label="Edit showroom"
                              title="Edit showroom"
                              onClick={() => onNavigate(`/admin/showrooms/${encodeURIComponent(item.id)}/edit`)}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              className="admin-assets-button admin-assets-button--ghost admin-assets-button--icon"
                              aria-label={actionId === item.id ? "Duplicating showroom" : "Duplicate showroom"}
                              title={actionId === item.id ? "Duplicating showroom" : "Duplicate showroom"}
                              disabled={actionId === item.id}
                              onClick={() => duplicate(item)}
                            >
                              <Copy size={14} />
                            </button>
                            {statusActions(item.status).map((action) => (
                              <button
                                key={action.status}
                                type="button"
                                className="admin-assets-button admin-assets-button--icon"
                                aria-label={action.aria}
                                title={action.aria}
                                disabled={actionId === item.id}
                                onClick={() => runLifecycle(item, action)}
                              >
                                <action.Icon size={14} />
                              </button>
                            ))}
                            <button
                              type="button"
                              className="admin-assets-button admin-assets-button--danger admin-assets-button--icon"
                              aria-label={canDelete ? "Delete showroom" : `Cannot delete — status is ${item.status}`}
                              title={canDelete ? "Delete showroom" : `Cannot delete — status is ${item.status}`}
                              disabled={actionId === item.id || !canDelete}
                              onClick={() => setDeleteTarget(item)}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                        {actionErrors[item.id] && (
                          <tr className="admin-assets-row">
                            <td colSpan={8} style={{ padding: "0.25rem 0.75rem 0.5rem" }}>
                              <AdminError error={actionErrors[item.id]} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function CreateShowroomDialog({ creating, error, onConfirm, onCancel }) {
  const [name, setName] = useState("");
  const trimmed = name.trim();

  function handleSubmit(event) {
    event.preventDefault();
    if (!trimmed || creating) return;
    onConfirm(trimmed);
  }

  return (
    <div className="admin-modal-overlay" role="dialog" aria-modal="true" aria-label="New Showroom" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="admin-dialog">
        <div className="admin-dialog-inner">
          <h3 className="admin-dialog-title">New Showroom</h3>
          <p className="admin-dialog-desc">Enter a name for the new showroom. You can configure space type and settings in the editor.</p>
          <form onSubmit={handleSubmit}>
            <label style={{ display: "block", marginBottom: "0.75rem" }}>
              <span style={{ display: "block", marginBottom: "0.25rem", fontSize: "0.8125rem", fontWeight: 600 }}>Showroom name</span>
              <input
                type="text"
                value={name}
                autoFocus
                placeholder="e.g. Summer Collection"
                onChange={(e) => setName(e.target.value)}
                style={{ width: "100%" }}
              />
            </label>
            {error && <AdminError error={error} />}
            <div className="admin-dialog-actions">
              <button type="button" onClick={onCancel} disabled={creating}>Cancel</button>
              <button type="submit" disabled={!trimmed || creating}>
                {creating ? "Creating..." : "Create Showroom"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}


function formatSpaceType(value) {
  return SHOWROOM_SPACE_TYPE_OPTIONS.find((o) => o.value === value)?.label ?? value ?? "-";
}

function formatDate(value) {
  return value ? new Date(value).toLocaleString() : "Never";
}
