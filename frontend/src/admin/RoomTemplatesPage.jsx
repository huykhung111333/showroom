import { useEffect, useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "../components/ui/Button";
import { AdminError, ConfirmDialog, ListToolbar, StatusBadge, useListFilter, useToast } from "./AdminCommon";
import {
  loadRoomTemplates,
  createRoomTemplate,
  updateRoomTemplate,
  deleteRoomTemplate,
} from "./showroomAdminApi";
import { loadAdminAssets } from "./adminApi";

// ─── Room Templates List ──────────────────────────────────────────────────────

export function RoomTemplatesPage({ adminApiKey, onNavigate }) {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null); // null | "new" | templateId
  const [actionId, setActionId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null); // null | template
  const toast = useToast();

  useEffect(() => {
    let cancelled = false;
    loadRoomTemplates(adminApiKey)
      .then((data) => { if (!cancelled) { setTemplates(data); setError(null); setLoading(false); } })
      .catch((err) => { if (!cancelled) { setError(err); setLoading(false); } });
    return () => { cancelled = true; };
  }, [adminApiKey]);

  async function handleDelete(template) {
    setConfirmDelete(null);
    setActionId(template.id);
    setError(null);
    try {
      await deleteRoomTemplate(template.id, adminApiKey);
      setTemplates((prev) => prev.filter((t) => t.id !== template.id));
      toast(`Template "${template.name}" deleted.`, "info");
    } catch (err) {
      setError(err);
    } finally {
      setActionId(null);
    }
  }

  function handleSaved(template, isNew) {
    if (isNew) {
      setTemplates((prev) => [...prev, template]);
    } else {
      setTemplates((prev) => prev.map((t) => t.id === template.id ? template : t));
    }
    toast(`Template "${template.name}" ${isNew ? "created" : "updated"}.`);
    setEditing(null);
  }

  const { query, setQuery, filtered } = useListFilter(templates, { searchFields: ["id", "name"] });
  const builtIn = filtered.filter((t) => t.isBuiltIn);
  const custom = filtered.filter((t) => !t.isBuiltIn);

  return (
    <section className="admin-card">
      {confirmDelete && (
        <ConfirmDialog
          title={`Delete template "${confirmDelete.name}"?`}
          description="This cannot be undone."
          confirmLabel="Delete"
          confirmVariant="danger"
          onConfirm={() => handleDelete(confirmDelete)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
      <div className="admin-card-header">
        <div>
          <h2>Room Templates</h2>
          <p>Manage reusable 3D room assets for showrooms.</p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <Button type="button" onClick={() => setEditing("new")}>
            <Plus aria-hidden="true" /> New Template
          </Button>
          <button type="button" onClick={() => onNavigate("/admin/showrooms")}>
            Back to Showrooms
          </button>
        </div>
      </div>

      {error && <AdminError error={error} />}

      {editing === "new" && (
        <TemplateForm
          adminApiKey={adminApiKey}
          onSave={(t) => handleSaved(t, true)}
          onCancel={() => setEditing(null)}
        />
      )}

      {loading && <p className="admin-muted">Loading templates...</p>}

      {!loading && (
        <ListToolbar query={query} onQuery={setQuery} placeholder="Search templates…" />
      )}

      {!loading && (
        <>
          <h3 style={{ marginTop: "1.5rem" }}>Built-in templates</h3>
          {builtIn.length === 0 && <p className="admin-muted">No built-in templates.</p>}
          {builtIn.length > 0 && (
            <div className="admin-table-wrapper">
              <table className="admin-table">
                <TemplateTableHead />
                <tbody>
                  {builtIn.map((t) => (
                    <TemplateRow
                      key={t.id}
                      template={t}
                      isBusy={actionId === t.id}
                      isBuiltIn
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 style={{ marginTop: "1.5rem" }}>Custom templates</h3>
          {custom.length === 0 && <p className="admin-muted">No custom templates yet. Create one above.</p>}
          {custom.length > 0 && (
            <div className="admin-table-wrapper">
              <table className="admin-table">
                <TemplateTableHead />
                <tbody>
                  {custom.map((t) => (
                    <TemplateRow
                      key={t.id}
                      template={t}
                      isBusy={actionId === t.id}
                      isEditing={editing === t.id}
                      onEdit={() => setEditing(t.id)}
                      onDelete={(t) => setConfirmDelete(t)}
                      onSave={(updated) => handleSaved(updated, false)}
                      onCancelEdit={() => setEditing(null)}
                      adminApiKey={adminApiKey}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function TemplateTableHead() {
  return (
    <thead>
      <tr>
        <th>Name</th>
        <th>Model asset</th>
        <th>Asset status</th>
        <th>Showrooms</th>
        <th />
      </tr>
    </thead>
  );
}

function TemplateRow({ template, isBusy, isBuiltIn, isEditing, onEdit, onDelete, onSave, onCancelEdit, adminApiKey }) {
  const assetStatus = template.modelAsset?.status ?? (template.modelAssetId ? "UNKNOWN" : "—");
  const assetKey = template.modelAsset?.key ?? template.modelAssetId ?? "—";
  const usageCount = template._count?.showrooms ?? 0;

  if (isEditing) {
    return (
      <tr>
        <td colSpan={5}>
          <TemplateForm
            template={template}
            adminApiKey={adminApiKey}
            onSave={onSave}
            onCancel={onCancelEdit}
          />
        </td>
      </tr>
    );
  }

  return (
    <tr>
      <td>
        <strong>{template.name}</strong>
        {isBuiltIn && <span className="admin-muted" style={{ marginLeft: "0.5rem" }}>(built-in)</span>}
      </td>
      <td className="admin-table-asset">{assetKey}</td>
      <td><StatusBadge status={assetStatus} /></td>
      <td>{usageCount}</td>
      <td className="admin-row-actions">
        {!isBuiltIn && (
          <>
            <button type="button" onClick={onEdit} disabled={isBusy}>
              <Pencil size={13} /> Edit
            </button>
            <button
              type="button"
              className="admin-danger-button"
              disabled={isBusy}
              onClick={() => onDelete(template)}
            >
              <Trash2 size={13} /> Delete
            </button>
          </>
        )}
        {isBuiltIn && <span className="admin-muted">Read-only</span>}
      </td>
    </tr>
  );
}

// ─── Template Create/Edit Form ────────────────────────────────────────────────

function TemplateForm({ template, adminApiKey, onSave, onCancel }) {
  const isNew = !template;
  const [form, setForm] = useState({
    name: template?.name ?? "",
    modelAssetId: template?.modelAssetId ?? "",
  });
  const [assets, setAssets] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadAdminAssets(adminApiKey)
      .then((data) => {
        // Only show MODEL assets that are READY
        setAssets((data ?? []).filter((a) => a.kind === "MODEL" && a.status === "READY"));
      })
      .catch(() => setAssets([]));
  }, [adminApiKey]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    setError(null);
    const payload = {
      name: form.name.trim(),
      ...(form.modelAssetId ? { modelAssetId: form.modelAssetId } : {}),
    };
    try {
      const result = isNew
        ? await createRoomTemplate(payload, adminApiKey)
        : await updateRoomTemplate(template.id, payload, adminApiKey);
      onSave(result);
    } catch (err) {
      setError(err);
      setSaving(false);
    }
  }

  return (
    <div className="admin-inline-form" style={{ padding: "1rem", background: "var(--admin-card-bg, #f8fafc)", borderRadius: 6, marginBottom: "1rem" }}>
      <h4 style={{ marginBottom: "0.75rem" }}>{isNew ? "New template" : `Edit: ${template.name}`}</h4>
      {error && <AdminError error={error} />}
      <form onSubmit={handleSubmit} className="admin-form">
        <label>
          <span>Template name <span aria-hidden="true">*</span></span>
          <input
            type="text"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. Modern Gallery"
            required
            autoFocus
          />
        </label>

        <label>
          <span>Model asset (GLB)</span>
          <select
            value={form.modelAssetId}
            onChange={(e) => setForm((f) => ({ ...f, modelAssetId: e.target.value }))}
          >
            <option value="">— No asset (placeholder) —</option>
            {assets.map((a) => (
              <option key={a.id} value={a.id}>{a.key} ({a.status})</option>
            ))}
          </select>
          {assets.length === 0 && (
            <small className="admin-muted">No READY MODEL assets found. Upload one first.</small>
          )}
        </label>

        <div className="admin-form-actions">
          <Button type="submit" disabled={saving || !form.name.trim()}>
            {saving ? "Saving…" : isNew ? "Create template" : "Save changes"}
          </Button>
          <button type="button" onClick={onCancel}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
