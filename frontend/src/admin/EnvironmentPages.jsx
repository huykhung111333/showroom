import { useEffect, useMemo, useRef, useState } from "react";
import { AdminError, ConfirmDialog, FieldError, FormSkeleton, ListToolbar, ValidationSummary, Vector3Fields, useListFilter, useNavigationGuard, useToast } from "./AdminCommon";
import { AssetStatus } from "./AssetPages";
import {
  createEnvironment,
  deleteEnvironment,
  loadAdminEnvironment,
  loadAdminEnvironments,
  loadAdminAssets,
  updateEnvironment,
  validateAsset,
} from "./adminApi";

const EMPTY_ENVIRONMENT = {
  id: "",
  name: "",
  hdrKey: "",
  ambientIntensity: 0.8,
  directionalIntensity: 1.4,
  directionalPosition: [4, 6, 4],
  environmentIntensity: 1,
  backgroundMode: "color",
  backgroundColor: "#f2f0eb",
  backgroundBlurriness: 0.35,
  isDefault: false,
  hdrAsset: null,
};

const BACKGROUND_MODES = [
  { value: "color", label: "Color" },
  { value: "hdr", label: "HDR" },
  { value: "blurred-hdr", label: "Blurred HDR" },
];

export function EnvironmentListPage({ adminApiKey, onNavigate, search }) {
  const [state, setState] = useState({ items: [], loading: true, error: null });
  useEffect(() => {
    const controller = new AbortController();
    loadAdminEnvironments(adminApiKey, { signal: controller.signal })
      .then((items) => setState({ items, loading: false, error: null }))
      .catch((error) => { if (error.name !== "AbortError") setState({ items: [], loading: false, error }); });
    return () => controller.abort();
  }, [adminApiKey]);

  const { query, setQuery, filtered } = useListFilter(state.items, { searchFields: ["id", "name"] });

  return (
    <section className="admin-card">
      <div className="admin-card-header"><div><h2>Environments</h2><p>Manage HDR asset keys and showroom lighting.</p></div><button type="button" onClick={() => onNavigate("/admin/environments/new")}>New Environment</button></div>
      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {state.loading && <p className="admin-muted">Loading environments...</p>}
      {state.error && <AdminError error={state.error} />}
      {!state.loading && !state.error && (
        <>
          <ListToolbar query={query} onQuery={setQuery} placeholder="Search environments…" />
          {filtered.length === 0 && <p className="admin-muted">No environments found.</p>}
          {filtered.length > 0 && <div className="admin-table-wrapper"><table className="admin-table"><thead><tr><th>Name</th><th>ID</th><th>HDR key</th><th>Lighting</th><th>Background</th><th /></tr></thead><tbody>{filtered.map((item) => <tr key={item.id}><td>{item.name} {item.isDefault && <span className="admin-badge badge--published">DEFAULT</span>}</td><td><code>{item.id}</code></td><td className="admin-table-asset">{item.hdrKey}</td><td>{item.ambientIntensity} / {item.directionalIntensity} / IBL {item.environmentIntensity}</td><td>{item.backgroundMode === "color" ? item.backgroundColor : item.backgroundMode}</td><td><button type="button" onClick={() => onNavigate(`/admin/environments/${encodeURIComponent(item.id)}/edit`)}>Edit</button></td></tr>)}</tbody></table></div>}
        </>
      )}
    </section>
  );
}

export function EnvironmentEditorPage({ adminApiKey, mode, environmentId, onNavigate, search }) {
  const [form, setForm] = useState(EMPTY_ENVIRONMENT);
  const [state, setState] = useState({ loading: mode === "edit", saving: false, deleting: false, error: null });
  const [assets, setAssets] = useState([]);
  const [validatingAssetId, setValidatingAssetId] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const savedFormRef = useRef(mode === "create" ? { ...EMPTY_ENVIRONMENT } : null);
  const toast = useToast();
  const { fieldErrors, formErrors } = useMemo(() => validate(form), [form]);
  const hasErrors = Object.values(fieldErrors).some(Boolean) || formErrors.length > 0;
  const isDirty = useMemo(
    () => savedFormRef.current ? JSON.stringify(form) !== JSON.stringify(savedFormRef.current) : false,
    [form],
  );
  const { pendingPath, confirmLeave, cancelLeave } = useNavigationGuard(isDirty, onNavigate);
  const update = (patch) => setForm((current) => ({ ...current, ...patch }));

  useEffect(() => {
    if (mode !== "edit") return;
    const controller = new AbortController();
    loadAdminEnvironment(environmentId, adminApiKey, { signal: controller.signal })
      .then((item) => {
        const loaded = mapEnvironment(item);
        setForm(loaded);
        savedFormRef.current = loaded;
        setState((current) => ({ ...current, loading: false }));
      })
      .catch((error) => { if (error.name !== "AbortError") setState((current) => ({ ...current, loading: false, error })); });
    return () => controller.abort();
  }, [adminApiKey, environmentId, mode]);

  useEffect(() => {
    const controller = new AbortController();
    loadAdminAssets(adminApiKey, { kind: "HDR", signal: controller.signal })
      .then(setAssets)
      .catch((error) => { if (error.name !== "AbortError") setState((current) => ({ ...current, error })); });
    return () => controller.abort();
  }, [adminApiKey]);

  const selectedAsset = assets.find((asset) => asset.key === form.hdrKey) ?? form.hdrAsset;

  async function inspectAsset() {
    if (!selectedAsset) return;
    setValidatingAssetId(selectedAsset.id);
    try {
      const updated = await validateAsset(selectedAsset.id, adminApiKey);
      setAssets((current) => current.map((item) => item.id === updated.id ? updated : item));
      update({ hdrAsset: updated });
      toast("HDR asset validation completed.");
      setState((current) => ({ ...current, error: null }));
    } catch (error) { setState((current) => ({ ...current, error })); }
    finally { setValidatingAssetId(null); }
  }

  async function submit(event) {
    event.preventDefault();
    if (hasErrors) return;
    setState((current) => ({ ...current, saving: true, error: null }));
    try {
      const payload = {
        id: form.id.trim(),
        name: form.name.trim(),
        hdrKey: form.hdrKey.trim(),
        ambientIntensity: form.ambientIntensity,
        directionalIntensity: form.directionalIntensity,
        directionalPosition: form.directionalPosition,
        environmentIntensity: form.environmentIntensity,
        backgroundMode: form.backgroundMode,
        backgroundColor: form.backgroundColor.trim(),
        backgroundBlurriness: form.backgroundBlurriness,
        isDefault: form.isDefault,
      };
      const saved = mode === "create"
        ? await createEnvironment(payload, adminApiKey)
        : await updateEnvironment(environmentId, Object.fromEntries(Object.entries(payload).filter(([key]) => key !== "id")), adminApiKey);
      const newForm = mapEnvironment(saved);
      setForm(newForm);
      savedFormRef.current = newForm;
      setState((current) => ({ ...current, saving: false }));
      toast("Saved successfully.");
      if (mode === "create") onNavigate(`/admin/environments/${encodeURIComponent(saved.id)}/edit?message=Created successfully.`);
    } catch (error) { setState((current) => ({ ...current, saving: false, error })); }
  }

  async function remove() {
    setShowDeleteConfirm(false);
    setState((current) => ({ ...current, deleting: true, error: null }));
    try { await deleteEnvironment(environmentId, adminApiKey); onNavigate("/admin/environments?message=Environment deleted."); }
    catch (error) { setState((current) => ({ ...current, deleting: false, error })); }
  }

  return (
    <section className="admin-card">
      {pendingPath && (
        <ConfirmDialog
          title="Leave without saving?"
          description="Your changes will be lost if you leave now."
          confirmLabel="Leave"
          confirmVariant="danger"
          onConfirm={confirmLeave}
          onCancel={cancelLeave}
        />
      )}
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
      <div className="admin-card-header"><div><h2>{mode === "create" ? "Create Environment" : `Edit Environment: ${environmentId}`}</h2><p>HDR files remain external assets; enter their relative storage key.</p></div></div>
      {state.loading && <FormSkeleton rows={9} />}
      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {state.error && <AdminError error={state.error} />}
      {!state.loading && (
        <form className="admin-form" noValidate onSubmit={submit}>
          <fieldset className="admin-fieldset">
            <legend>Environment</legend>
            <label><span>ID</span><input value={form.id} disabled={mode === "edit"} onChange={(e) => update({ id: e.target.value })} /></label>
            <FieldError error={fieldErrors.id} />
            <label><span>Name</span><input value={form.name} onChange={(e) => update({ name: e.target.value })} /></label>
            <FieldError error={fieldErrors.name} />
            <label><span>HDR asset key</span><input value={form.hdrKey} placeholder="hdr/dawn.hdr" onChange={(e) => update({ hdrKey: e.target.value, hdrAsset: null })} /></label>
            <FieldError error={fieldErrors.hdrKey} />
            <label><span>Select HDR asset</span><select aria-label="Select HDR asset" value={assets.some((asset) => asset.key === form.hdrKey) ? form.hdrKey : ""} onChange={(event) => update({ hdrKey: event.target.value, hdrAsset: assets.find((asset) => asset.key === event.target.value) ?? null })}><option value="">Enter a key manually</option>{assets.map((asset) => <option key={asset.id} value={asset.key}>{asset.key} ({asset.status})</option>)}</select></label>
            {selectedAsset && <div className="admin-asset-inline"><AssetStatus asset={selectedAsset} /><button type="button" disabled={Boolean(validatingAssetId)} onClick={inspectAsset}>{validatingAssetId ? "Validating..." : "Validate HDR asset"}</button></div>}
            <NumberField label="Ambient intensity" value={form.ambientIntensity} onChange={(ambientIntensity) => update({ ambientIntensity })} />
            <NumberField label="Directional intensity" value={form.directionalIntensity} onChange={(directionalIntensity) => update({ directionalIntensity })} />
            <Vector3Fields label="Directional position" value={form.directionalPosition} onChange={(directionalPosition) => update({ directionalPosition })} />
          </fieldset>
          <fieldset className="admin-fieldset">
            <legend>HDR lighting/reflection</legend>
            <NumberField label="Environment intensity" value={form.environmentIntensity} onChange={(environmentIntensity) => update({ environmentIntensity })} />
          </fieldset>
          <fieldset className="admin-fieldset">
            <legend>Visible background</legend>
            <label><span>Background mode</span><select value={form.backgroundMode} onChange={(event) => update({ backgroundMode: event.target.value })}>{BACKGROUND_MODES.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}</select></label>
            <label><span>Background color</span><input value={form.backgroundColor} onChange={(event) => update({ backgroundColor: event.target.value })} /></label>
            <FieldError error={fieldErrors.backgroundColor} />
            <NumberField label="Background blurriness" value={form.backgroundBlurriness} min={0} max={1} step={0.05} onChange={(backgroundBlurriness) => update({ backgroundBlurriness })} />
            <label className="admin-checkbox"><input type="checkbox" checked={form.isDefault} onChange={(event) => update({ isDefault: event.target.checked })} /><span>Default public showroom environment</span></label>
          </fieldset>
          <ValidationSummary errors={formErrors} />
          <div className="admin-form-actions">
            <button type="submit" disabled={state.saving || state.deleting || hasErrors}>{state.saving ? "Saving..." : mode === "create" ? "Create Environment" : "Save Changes"}</button>
            <button type="button" onClick={() => onNavigate("/admin/environments")}>
              {mode === "create" ? "Cancel" : "Back to list"}
            </button>
            {mode === "edit" && (
              <button type="button" className="admin-danger-button" disabled={state.saving || state.deleting || form.isDefault} onClick={() => setShowDeleteConfirm(true)}>
                {form.isDefault ? "Default cannot be deleted" : state.deleting ? "Deleting..." : "Delete Environment"}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

function mapEnvironment(item) {
  return {
    id: item.id,
    name: item.name,
    hdrKey: item.hdrKey,
    hdrAsset: item.hdrAsset ?? null,
    ambientIntensity: item.ambientIntensity,
    directionalIntensity: item.directionalIntensity,
    directionalPosition: [...item.directionalPosition],
    environmentIntensity: item.environmentIntensity ?? 1,
    backgroundMode: item.backgroundMode ?? "color",
    backgroundColor: item.backgroundColor ?? "#f2f0eb",
    backgroundBlurriness: item.backgroundBlurriness ?? 0.35,
    isDefault: Boolean(item.isDefault),
  };
}

function validate(form) {
  const fieldErrors = { id: null, name: null, hdrKey: null, backgroundColor: null };
  const formErrors = [];
  if (!form.id.trim()) fieldErrors.id = "Environment ID is required.";
  if (!form.name.trim()) fieldErrors.name = "Environment name is required.";
  if (!form.hdrKey.trim()) {
    fieldErrors.hdrKey = "HDR asset key is required.";
  } else if (/^(?:https?:)?\/\//i.test(form.hdrKey) || form.hdrKey.includes("..") || form.hdrKey.includes("\\")) {
    fieldErrors.hdrKey = "HDR asset key must be a safe relative path, not a public URL.";
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(form.backgroundColor.trim())) fieldErrors.backgroundColor = "Background color must be a 6-digit hex color.";
  if (!BACKGROUND_MODES.some((mode) => mode.value === form.backgroundMode)) formErrors.push("Background mode must be color, HDR, or blurred HDR.");
  for (const [label, value] of [["Ambient intensity", form.ambientIntensity], ["Directional intensity", form.directionalIntensity], ["Environment intensity", form.environmentIntensity]]) {
    if (!Number.isFinite(value) || value < 0) formErrors.push(`${label} must be a non-negative finite number.`);
  }
  if (!Number.isFinite(form.backgroundBlurriness) || form.backgroundBlurriness < 0 || form.backgroundBlurriness > 1) formErrors.push("Background blurriness must be between 0 and 1.");
  if (!Array.isArray(form.directionalPosition) || form.directionalPosition.length !== 3 || form.directionalPosition.some((value) => !Number.isFinite(value))) formErrors.push("Directional position must contain exactly 3 finite numbers.");
  return { fieldErrors, formErrors };
}

function NumberField({ label, value, onChange, min = 0, max, step = 0.1 }) {
  return <label><span>{label}</span><input type="number" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} /></label>;
}
