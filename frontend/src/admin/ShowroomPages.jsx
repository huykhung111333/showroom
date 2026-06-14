import { useEffect, useState } from "react";

// Temporary placeholder — replaced in Phase 3 with the full 3D editor
export function ShowroomEditorPlaceholder({ showroomId, onNavigate }) {
  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2>Showroom Editor</h2>
          <p>3D editor coming in Phase 3. Showroom ID: <code>{showroomId}</code></p>
        </div>
        <button type="button" onClick={() => onNavigate("/admin/showrooms")}>Back to list</button>
      </div>
    </section>
  );
}

import { Plus } from "lucide-react";
import { Button } from "../components/ui/Button";
import { AdminError } from "./AdminCommon";
import {
  loadAdminShowrooms,
  createShowroom,
  cloneShowroom,
  archiveShowroom,
  publishShowroom,
  unpublishShowroom,
  relistShowroom,
  restoreShowroom,
  loadRoomTemplates,
} from "./showroomAdminApi";

const STATUS_LABELS = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  UNLISTED: "Unlisted",
  ARCHIVED: "Archived",
};

// ─── Listing Page ─────────────────────────────────────────────────────────────

export function ShowroomListPage({ adminApiKey, search, onNavigate }) {
  const [state, setState] = useState({
    showrooms: [],
    total: 0,
    loading: true,
    actionId: null,
    error: null,
    success: null,
  });
  const [statusFilter, setStatusFilter] = useState(
    new URLSearchParams(search).get("status") ?? "",
  );

  useEffect(() => {
    const controller = new AbortController();
    setState((s) => ({ ...s, loading: true, error: null }));
    loadAdminShowrooms(adminApiKey, {
      status: statusFilter || undefined,
      signal: controller.signal,
    })
      .then(({ data, total }) =>
        setState({ showrooms: data, total, loading: false, actionId: null, error: null, success: null }),
      )
      .catch((error) => {
        if (error.name !== "AbortError")
          setState((s) => ({ ...s, loading: false, error }));
      });
    return () => controller.abort();
  }, [adminApiKey, statusFilter]);

  async function handleAction(showroom, action) {
    setState((s) => ({ ...s, actionId: showroom.id, error: null, success: null }));
    const actions = {
      publish: publishShowroom,
      unpublish: unpublishShowroom,
      relist: relistShowroom,
      archive: archiveShowroom,
      restore: restoreShowroom,
    };
    try {
      const updated = await actions[action](showroom.id, adminApiKey);
      setState((s) => ({
        ...s,
        showrooms: s.showrooms.map((item) =>
          item.id === updated.id ? { ...item, status: updated.status } : item,
        ),
        actionId: null,
        success: `"${showroom.name}" is now ${STATUS_LABELS[updated.status] ?? updated.status}.`,
      }));
    } catch (error) {
      setState((s) => ({ ...s, actionId: null, error }));
    }
  }

  async function handleClone(showroom) {
    setState((s) => ({ ...s, actionId: showroom.id, error: null, success: null }));
    try {
      const cloned = await cloneShowroom(showroom.id, adminApiKey);
      onNavigate(`/admin/showrooms/${encodeURIComponent(cloned.id)}/edit`);
    } catch (error) {
      setState((s) => ({ ...s, actionId: null, error }));
    }
  }

  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2>Showrooms V2</h2>
          <p>Build and manage multi-product 3D spaces.</p>
        </div>
        <Button type="button" onClick={() => onNavigate("/admin/showrooms/new")}>
          <Plus aria-hidden="true" />
          New Showroom
        </Button>
      </div>

      <div className="admin-filters">
        <label>
          <span>Filter by status</span>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All</option>
            {Object.entries(STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      </div>

      {state.success && <p className="admin-success">{state.success}</p>}
      {state.loading && <p className="admin-muted">Loading showrooms...</p>}
      {state.error && <AdminError error={state.error} />}

      {!state.loading && !state.error && (
        <div className="admin-table-wrapper">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Products</th>
                <th>Draft</th>
                <th>Updated</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {state.showrooms.length === 0 && (
                <tr>
                  <td colSpan={6} className="admin-muted">No showrooms found.</td>
                </tr>
              )}
              {state.showrooms.map((showroom) => (
                <ShowroomRow
                  key={showroom.id}
                  showroom={showroom}
                  isBusy={state.actionId === showroom.id}
                  onNavigate={onNavigate}
                  onAction={handleAction}
                  onClone={handleClone}
                />
              ))}
            </tbody>
          </table>
          <p className="admin-muted">{state.total} total</p>
        </div>
      )}
    </section>
  );
}

function ShowroomRow({ showroom, isBusy, onNavigate, onAction, onClone }) {
  const productCount = showroom._count?.products ?? showroom.products?.length ?? "—";
  const hasDraft = !!showroom.draft;
  const updatedAt = showroom.updatedAt
    ? new Date(showroom.updatedAt).toLocaleDateString()
    : "—";

  return (
    <tr>
      <td>
        <strong>{showroom.name}</strong>
        {showroom.description && (
          <div className="admin-muted" style={{ fontSize: "0.85em" }}>
            {showroom.description}
          </div>
        )}
      </td>
      <td>
        <span className={`admin-status admin-status-${showroom.status?.toLowerCase()}`}>
          {STATUS_LABELS[showroom.status] ?? showroom.status}
        </span>
      </td>
      <td>{productCount}</td>
      <td>{hasDraft ? <span className="admin-status admin-status-draft">Has Draft</span> : <span className="admin-muted">—</span>}</td>
      <td>{updatedAt}</td>
      <td className="admin-row-actions">
        <button
          type="button"
          onClick={() => onNavigate(`/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`)}
        >
          Edit
        </button>
        <button type="button" disabled={isBusy} onClick={() => onClone(showroom)}>
          Clone
        </button>
        {showroom.status === "DRAFT" && (
          <button type="button" disabled={isBusy} onClick={() => onAction(showroom, "publish")}>
            Publish
          </button>
        )}
        {showroom.status === "PUBLISHED" && (
          <>
            <a href={`/showrooms/${encodeURIComponent(showroom.id)}`} target="_blank" rel="noreferrer">
              View Live
            </a>
            <button type="button" disabled={isBusy} onClick={() => onAction(showroom, "unpublish")}>
              Unlist
            </button>
          </>
        )}
        {showroom.status === "UNLISTED" && (
          <>
            <button type="button" disabled={isBusy} onClick={() => onAction(showroom, "relist")}>
              Re-publish
            </button>
          </>
        )}
        {showroom.status === "ARCHIVED" && (
          <button type="button" disabled={isBusy} onClick={() => onAction(showroom, "restore")}>
            Restore
          </button>
        )}
        {showroom.status !== "ARCHIVED" && (
          <button
            type="button"
            className="admin-danger-button"
            disabled={isBusy}
            onClick={() => onAction(showroom, "archive")}
          >
            Archive
          </button>
        )}
      </td>
    </tr>
  );
}

// ─── Create Page ──────────────────────────────────────────────────────────────

export function ShowroomCreatePage({ adminApiKey, onNavigate }) {
  const [templates, setTemplates] = useState([]);
  const [form, setForm] = useState({
    name: "",
    description: "",
    roomSource: "blank",
    spaceType: "INFINITE_STUDIO",
    roomTemplateId: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadRoomTemplates(adminApiKey)
      .then(setTemplates)
      .catch(() => setTemplates([]));
  }, [adminApiKey]);

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim()) return;

    setSaving(true);
    setError(null);

    const isTemplate = form.roomSource === "template" && form.roomTemplateId;
    const payload = {
      name: form.name.trim(),
      ...(form.description.trim() && { description: form.description.trim() }),
      spaceType: isTemplate ? "TEMPLATE" : form.spaceType,
      ...(isTemplate ? { roomTemplateId: form.roomTemplateId } : {}),
    };

    try {
      const showroom = await createShowroom(payload, adminApiKey);
      onNavigate(`/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`);
    } catch (err) {
      setError(err);
      setSaving(false);
    }
  }

  const customTemplates = templates.filter((t) => !t.isBuiltIn);
  const builtInTemplates = templates.filter((t) => t.isBuiltIn);

  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2>New Showroom</h2>
          <p>Create a multi-product 3D space.</p>
        </div>
        <Button type="button" onClick={() => onNavigate("/admin/showrooms")}>
          Back
        </Button>
      </div>

      {error && <AdminError error={error} />}

      <form onSubmit={handleSubmit} className="admin-form">
        <label>
          <span>Name <span aria-hidden="true">*</span></span>
          <input
            type="text"
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="e.g. Summer Collection 2026"
            required
            autoFocus
          />
        </label>

        <label>
          <span>Description</span>
          <textarea
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Optional description for the listing page"
            rows={3}
          />
        </label>

        <fieldset>
          <legend>Room Source</legend>

          <label className="admin-radio">
            <input
              type="radio"
              name="roomSource"
              value="blank"
              checked={form.roomSource === "blank"}
              onChange={() => set("roomSource", "blank")}
            />
            <span>Blank room</span>
          </label>

          {form.roomSource === "blank" && (
            <div style={{ marginLeft: "1.5rem", marginTop: "0.5rem" }}>
              <select value={form.spaceType} onChange={(e) => set("spaceType", e.target.value)}>
                <option value="INFINITE_STUDIO">Infinite Studio (open white space)</option>
                <option value="BOUNDED_ROOM">Bounded Room (parametric walls)</option>
              </select>
            </div>
          )}

          {(builtInTemplates.length > 0 || customTemplates.length > 0) && (
            <label className="admin-radio">
              <input
                type="radio"
                name="roomSource"
                value="template"
                checked={form.roomSource === "template"}
                onChange={() => set("roomSource", "template")}
              />
              <span>Use a room template</span>
            </label>
          )}

          {form.roomSource === "template" && (
            <div style={{ marginLeft: "1.5rem", marginTop: "0.5rem" }}>
              <select
                value={form.roomTemplateId}
                onChange={(e) => set("roomTemplateId", e.target.value)}
                required={form.roomSource === "template"}
              >
                <option value="">— Select a template —</option>
                {builtInTemplates.length > 0 && (
                  <optgroup label="Built-in">
                    {builtInTemplates.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </optgroup>
                )}
                {customTemplates.length > 0 && (
                  <optgroup label="Custom">
                    {customTemplates.map((t) => (
                      <option
                        key={t.id}
                        value={t.id}
                        disabled={t.modelAsset?.status !== "READY"}
                      >
                        {t.name}
                        {t.modelAsset?.status !== "READY" ? " (asset not ready)" : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          )}
        </fieldset>

        <div className="admin-form-actions">
          <Button type="submit" disabled={saving || !form.name.trim()}>
            {saving ? "Creating…" : "Create & Open Editor"}
          </Button>
          <button type="button" onClick={() => onNavigate("/admin/showrooms")}>
            Cancel
          </button>
        </div>
      </form>
    </section>
  );
}
