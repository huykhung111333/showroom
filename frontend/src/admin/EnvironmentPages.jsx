import { useEffect, useState } from "react";
import { AdminError, ConfirmDialog, FormSkeleton, StatusBadge, useToast } from "./AdminCommon";
import {
  createEnvironment,
  deleteEnvironment,
  loadAdminAssets,
  loadAdminEnvironment,
  loadAdminEnvironments,
  replaceEnvironmentHdrAsset,
  updateEnvironment,
} from "./adminApi";

const emptyForm = {
  id: "",
  name: "",
  hdrUrl: "",
  ambientIntensity: 0.6,
  directionalIntensity: 1.1,
  isDefault: false,
};

export function EnvironmentListPage({ adminApiKey, onNavigate, search }) {
  const [state, setState] = useState({ items: [], loading: true, error: null });

  useEffect(() => {
    const controller = new AbortController();
    loadAdminEnvironments(adminApiKey, { signal: controller.signal })
      .then((items) => setState({ items, loading: false, error: null }))
      .catch((error) => { if (error.name !== "AbortError") setState({ items: [], loading: false, error }); });
    return () => controller.abort();
  }, [adminApiKey]);

  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div><h2>Environments</h2><p>Manage HDR environments for product viewing.</p></div>
        <button type="button" onClick={() => onNavigate("/admin/environments/new")}>Create Environment</button>
      </div>
      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {state.loading && <p className="admin-muted">Loading environments...</p>}
      {state.error && <AdminError error={state.error} />}
      {!state.loading && !state.error && (
        <div className="admin-table-wrapper">
          <table className="admin-table">
            <thead><tr><th>ID</th><th>Name</th><th>HDR</th><th>Default</th><th /></tr></thead>
            <tbody>
              {state.items.map((environment) => (
                <tr key={environment.id}>
                  <td><code>{environment.id}</code></td>
                  <td>{environment.name}</td>
                  <td>{environment.hdrUrl}</td>
                  <td>{environment.isDefault ? <StatusBadge status="READY" /> : <span className="admin-muted">No</span>}</td>
                  <td className="admin-row-actions">
                    <button type="button" onClick={() => onNavigate(`/admin/environments/${encodeURIComponent(environment.id)}/edit`)}>Edit</button>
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

export function EnvironmentEditorPage({ adminApiKey, environmentId, mode, onNavigate, search }) {
  const [form, setForm] = useState(emptyForm);
  const [assets, setAssets] = useState([]);
  const [state, setState] = useState({ loading: mode === "edit", saving: false, deleting: false, error: null });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const toast = useToast();

  useEffect(() => {
    const controller = new AbortController();
    loadAdminAssets(adminApiKey, { kind: "HDR", signal: controller.signal })
      .then((items) => setAssets(items.filter((asset) => asset.kind === "HDR")))
      .catch(() => setAssets([]));
    return () => controller.abort();
  }, [adminApiKey]);

  useEffect(() => {
    if (mode !== "edit") return;
    const controller = new AbortController();
    loadAdminEnvironment(environmentId, adminApiKey, { signal: controller.signal })
      .then((environment) => {
        setForm({
          id: environment.id,
          name: environment.name,
          hdrUrl: environment.hdrUrl,
          ambientIntensity: environment.ambientIntensity ?? 0.6,
          directionalIntensity: environment.directionalIntensity ?? 1.1,
          isDefault: Boolean(environment.isDefault),
        });
        setState((current) => ({ ...current, loading: false, error: null }));
      })
      .catch((error) => { if (error.name !== "AbortError") setState((current) => ({ ...current, loading: false, error })); });
    return () => controller.abort();
  }, [adminApiKey, environmentId, mode]);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setState((current) => ({ ...current, saving: true, error: null }));
    const payload = {
      id: form.id.trim(),
      name: form.name.trim(),
      hdrUrl: form.hdrUrl.trim(),
      ambientIntensity: Number(form.ambientIntensity),
      directionalIntensity: Number(form.directionalIntensity),
      directionalPosition: [4, 6, 3],
      isDefault: form.isDefault,
    };
    try {
      const environment = mode === "create"
        ? await createEnvironment(payload, adminApiKey)
        : await updateEnvironment(environmentId, payload, adminApiKey);
      if (mode === "create") {
        onNavigate(`/admin/environments/${encodeURIComponent(environment.id)}/edit?message=Created successfully.`);
      } else {
        setState((current) => ({ ...current, saving: false }));
        toast("Saved successfully.");
      }
    } catch (error) {
      setState((current) => ({ ...current, saving: false, error }));
    }
  }

  async function remove() {
    setShowDeleteConfirm(false);
    setState((current) => ({ ...current, deleting: true, error: null }));
    try {
      await deleteEnvironment(environmentId, adminApiKey);
      onNavigate("/admin/environments?message=Environment deleted.");
    } catch (error) {
      setState((current) => ({ ...current, deleting: false, error }));
    }
  }

  async function assignHdrAsset(assetId) {
    if (!assetId || mode !== "edit") return;
    setState((current) => ({ ...current, saving: true, error: null }));
    try {
      const environment = await replaceEnvironmentHdrAsset(environmentId, assetId, adminApiKey);
      setForm((current) => ({ ...current, hdrUrl: environment.hdrUrl }));
      setState((current) => ({ ...current, saving: false }));
      toast("Saved successfully.");
    } catch (error) {
      setState((current) => ({ ...current, saving: false, error }));
    }
  }

  return (
    <section className="admin-card">
      {showDeleteConfirm && (
        <ConfirmDialog
          title={`Delete environment "${environmentId}"?`}
          description="This cannot be undone."
          confirmLabel="Delete"
          confirmVariant="danger"
          onConfirm={remove}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
      <div className="admin-card-header">
        <div><h2>{mode === "create" ? "Create Environment" : "Edit Environment"}</h2><p>{environmentId ?? "New environment"}</p></div>
      </div>
      {state.loading && <FormSkeleton rows={5} />}
      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {state.error && <AdminError error={state.error} />}
      {!state.loading && (
        <form className="admin-form" onSubmit={save}>
          <fieldset className="admin-fieldset">
            <label>
              <span>ID</span>
              <input value={form.id} disabled={mode === "edit"} onChange={(e) => update("id", e.target.value)} />
            </label>
            <label>
              <span>Name</span>
              <input value={form.name} onChange={(e) => update("name", e.target.value)} />
            </label>
            <label>
              <span>HDR asset key</span>
              <input value={form.hdrUrl} onChange={(e) => update("hdrUrl", e.target.value)} />
            </label>
            {mode === "edit" && (
              <label>
                <span>Select HDR asset</span>
                <select value="" onChange={(e) => assignHdrAsset(e.target.value)}>
                  <option value="">Select HDR asset...</option>
                  {form.hdrUrl && !assets.some((asset) => asset.key === form.hdrUrl) && (
                    <option value="" disabled>{form.hdrUrl}</option>
                  )}
                  {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.key} ({asset.status})</option>)}
                </select>
              </label>
            )}
            <label>
              <span>Ambient intensity</span>
              <input type="number" step="any" value={form.ambientIntensity} onChange={(e) => update("ambientIntensity", e.target.value)} />
            </label>
            <label>
              <span>Directional intensity</span>
              <input type="number" step="any" value={form.directionalIntensity} onChange={(e) => update("directionalIntensity", e.target.value)} />
            </label>
          </fieldset>
          <div className="admin-form-actions">
            <button type="submit" disabled={state.saving || !form.id.trim() || !form.name.trim() || !form.hdrUrl.trim()}>
              {state.saving ? "Saving..." : mode === "create" ? "Create Environment" : "Save Changes"}
            </button>
            <button type="button" onClick={() => onNavigate("/admin/environments")}>Back to list</button>
            {mode === "edit" && (
              <button type="button" className="admin-danger-button" disabled={state.deleting} onClick={() => setShowDeleteConfirm(true)}>
                {state.deleting ? "Deleting..." : "Delete Environment"}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
