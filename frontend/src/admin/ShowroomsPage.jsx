import { useEffect, useState } from "react";
import { Copy, Monitor, Plus, Trash2 } from "lucide-react";
import { Button } from "../components/ui/Button";
import { AdminError, StatusBadge } from "./AdminCommon";
import { createShowroom, deleteShowroom, duplicateShowroom, loadAdminShowrooms } from "./adminApi";

export function ShowroomsPage({ adminApiKey, onNavigate }) {
  const [state, setState] = useState({ items: [], loading: true, actionId: null, error: null });

  useEffect(() => {
    const controller = new AbortController();
    loadAdminShowrooms(adminApiKey, { signal: controller.signal, limit: 100 })
      .then((body) => setState({ items: body.data ?? [], loading: false, actionId: null, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") setState({ items: [], loading: false, actionId: null, error });
      });
    return () => controller.abort();
  }, [adminApiKey]);

  async function createNew() {
    const name = window.prompt("Showroom name:");
    if (!name?.trim()) return;
    setState((current) => ({ ...current, actionId: "new", error: null }));
    try {
      const showroom = await createShowroom({ name: name.trim() }, adminApiKey);
      onNavigate(`/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`);
    } catch (error) {
      setState((current) => ({ ...current, actionId: null, error }));
    }
  }

  async function duplicate(item) {
    setState((current) => ({ ...current, actionId: item.id, error: null }));
    try {
      const copy = await duplicateShowroom(item.id, `Copy of ${item.name}`, adminApiKey);
      setState((current) => ({ ...current, items: [copy, ...current.items], actionId: null }));
    } catch (error) {
      setState((current) => ({ ...current, actionId: null, error }));
    }
  }

  async function remove(item) {
    if (!window.confirm(`Delete "${item.name}"?`)) return;
    setState((current) => ({ ...current, actionId: item.id, error: null }));
    try {
      await deleteShowroom(item.id, adminApiKey);
      setState((current) => ({ ...current, items: current.items.filter((entry) => entry.id !== item.id), actionId: null }));
    } catch (error) {
      setState((current) => ({ ...current, actionId: null, error }));
    }
  }

  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div>
          <h2>Showrooms</h2>
          <p>Manage multi-product showroom spaces.</p>
        </div>
        <Button type="button" onClick={createNew} disabled={state.actionId === "new"}>
          <Plus aria-hidden="true" /> New Showroom
        </Button>
      </div>

      {state.error && <AdminError error={state.error} />}
      {state.loading && <p className="admin-muted">Loading showrooms...</p>}
      {!state.loading && state.items.length === 0 && (
        <div className="admin-empty-state">
          <Monitor size={40} aria-hidden="true" />
          <p>No showrooms yet.</p>
          <small>A showroom is a space that groups multiple products together.</small>
        </div>
      )}
      {!state.loading && state.items.length > 0 && (
        <div className="admin-table-wrapper">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Slug</th>
                <th>Status</th>
                <th>Placements</th>
                <th>Public</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {state.items.map((item) => (
                <tr key={item.id}>
                  <td>{item.name}</td>
                  <td><code>{item.slug}</code></td>
                  <td><StatusBadge status={item.status} /></td>
                  <td>{item.placements?.length ?? 0}</td>
                  <td>
                    {item.status === "PUBLISHED" ? (
                      <a href={`/showrooms/${encodeURIComponent(item.slug || item.id)}`} target="_blank" rel="noreferrer">Open</a>
                    ) : (
                      <span className="admin-muted">Not public</span>
                    )}
                  </td>
                  <td className="admin-row-actions">
                    <button type="button" onClick={() => onNavigate(`/admin/showrooms/${encodeURIComponent(item.id)}/edit`)}>Edit</button>
                    <button type="button" disabled={state.actionId === item.id} onClick={() => duplicate(item)}>
                      <Copy aria-hidden="true" /> Duplicate
                    </button>
                    <button type="button" className="admin-danger-button" disabled={state.actionId === item.id || item.status === "PUBLISHED"} onClick={() => remove(item)}>
                      <Trash2 aria-hidden="true" /> Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
