import { useCallback, useEffect, useState } from "react";
import { AdminError, ConfirmDialog, FormSkeleton, ListToolbar, Pagination, StatusBadge, useListFilter, usePagination, useToast } from "./AdminCommon";
import {
  createAsset,
  createUpload,
  completeUpload,
  cancelUpload,
  deleteAsset,
  loadAdminAsset,
  loadAdminAssets,
  loadUploadCapabilities,
  uploadAssetFile,
  updateAsset,
  validateAllAssets,
  validateAsset,
} from "./adminApi";

export function AssetStatus({ asset }) {
  if (!asset) return <span className="admin-muted">Unlinked</span>;
  return <StatusBadge status={asset.status} />;
}

const KIND_OPTIONS = [
  { value: "MODEL", label: "Model" },
  { value: "HDR",   label: "HDR" },
  { value: "IMAGE", label: "Image" },
  { value: "OTHER", label: "Other" },
];
const STATUS_OPTIONS = [
  { value: "READY",      label: "Ready" },
  { value: "PROCESSING", label: "Processing" },
  { value: "FAILED",     label: "Failed" },
];

export function AssetListPage({ adminApiKey, onNavigate, search }) {
  const [state, setState] = useState({ items: [], loading: true, actionId: null, error: null });
  const load = useCallback(() => loadAdminAssets(adminApiKey).then((items) => setState((current) => ({ ...current, items, loading: false, actionId: null, error: null }))).catch((error) => setState((current) => ({ ...current, loading: false, actionId: null, error }))), [adminApiKey]);
  useEffect(() => { load(); }, [load]);

  const toast = useToast();

  const { query, setQuery, filter: kindFilter, setFilter: setKindFilter, filtered: byKind } =
    useListFilter(state.items, { searchFields: ["key", "mimeType"], filterField: "kind" });
  const { filter: statusFilter, setFilter: setStatusFilter, filtered } =
    useListFilter(byKind, { searchFields: [], filterField: "status" });
  const { page, pageCount, pageItems, goTo } = usePagination(filtered, 20);

  async function validateOne(asset) {
    setState((current) => ({ ...current, actionId: asset.id, error: null }));
    // Optimistic: show PROCESSING while in-flight
    setState((current) => ({ ...current, items: current.items.map((item) => item.id === asset.id ? { ...item, status: "PROCESSING" } : item) }));
    try {
      const updated = await validateAsset(asset.id, adminApiKey);
      setState((current) => ({ ...current, actionId: null, items: current.items.map((item) => item.id === updated.id ? updated : item) }));
      toast(`Validated ${asset.key}.`);
    } catch (error) {
      setState((current) => ({ ...current, actionId: null, error, items: current.items.map((item) => item.id === asset.id ? { ...item, status: asset.status } : item) }));
    }
  }

  async function validateAll() {
    setState((current) => ({ ...current, actionId: "all", error: null }));
    try {
      const result = await validateAllAssets(adminApiKey);
      await load();
      toast(`Validated ${result.validated.length} assets.`);
    } catch (error) { setState((current) => ({ ...current, actionId: null, error })); }
  }

  return <section className="admin-card">
    <div className="admin-card-header"><div><h2>Assets</h2><p>Inspect storage objects and manage their validation state.</p></div><div className="admin-row-actions"><button type="button" disabled={state.actionId === "all"} onClick={validateAll}>Validate all</button><button type="button" onClick={() => onNavigate("/admin/assets/upload")}>Upload Asset</button><button type="button" onClick={() => onNavigate("/admin/assets/new")}>New Asset</button></div></div>
    {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
    {state.loading && <p className="admin-muted">Loading assets...</p>}
    {state.error && <AdminError error={state.error} />}
    {!state.loading && !state.error && (
      <>
        <ListToolbar query={query} onQuery={setQuery} filter={kindFilter} onFilter={setKindFilter} filterOptions={KIND_OPTIONS} placeholder="Search by key or MIME type…">
          <select className="admin-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="ALL">All statuses</option>
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </ListToolbar>
        {filtered.length === 0 && <p className="admin-muted">No assets found.</p>}
        {filtered.length > 0 && <div className="admin-table-wrapper"><table className="admin-table"><thead><tr><th>Key</th><th>Kind</th><th>Status</th><th>Size</th><th>MIME</th><th>Last validated</th><th>Referenced by</th><th /></tr></thead><tbody>{pageItems.map((asset) => <tr key={asset.id}><td className="admin-table-asset">{asset.key}</td><td><StatusBadge status={asset.kind} /></td><td><StatusBadge status={asset.status} /></td><td>{formatSize(asset.sizeBytes)}</td><td>{asset.mimeType ?? "-"}</td><td>{formatDate(asset.lastValidatedAt)}</td><td>{asset.referencedBy.length ? asset.referencedBy.map((ref) => `${ref.type}: ${ref.name}`).join(", ") : "None"}</td><td className="admin-row-actions"><button type="button" disabled={state.actionId === asset.id} onClick={() => validateOne(asset)}>Validate</button><button type="button" onClick={() => onNavigate(`/admin/assets/${encodeURIComponent(asset.id)}/edit`)}>Edit</button></td></tr>)}</tbody></table>
        <Pagination page={page} pageCount={pageCount} goTo={goTo} /></div>}
      </>
    )}
  </section>;
}

export function AssetUploadPage({ adminApiKey, onNavigate }) {
  const [capabilities, setCapabilities] = useState(null);
  const [file, setFile] = useState(null);
  const [form, setForm] = useState({ kind: "MODEL", slug: "", key: "" });
  const [state, setState] = useState({ phase: "preparing", progress: 0, asset: null, error: null });
  const [controller, setController] = useState(null);

  useEffect(() => {
    loadUploadCapabilities(adminApiKey)
      .then(setCapabilities)
      .catch((error) => setState((current) => ({ ...current, phase: "failed", error })));
  }, [adminApiKey]);

  const extension = file ? file.name.slice(file.name.lastIndexOf(".")).toLowerCase() : "";
  const recommendedKey = file && form.slug.trim() ? suggestAssetKey(form.kind, form.slug, file.name) : "";
  const selectedKey = form.key.trim() || recommendedKey;
  const validationError = validateSelectedFile(file, form.kind, selectedKey, capabilities);

  async function startUpload(event, retryAsset = null) {
    event?.preventDefault();
    if (validationError || !file) return;
    const abortController = new AbortController();
    setController(abortController);
    setState((current) => ({ ...current, phase: "creating", progress: 0, error: null }));
    try {
      let retry = retryAsset;
      if (retry?.status === "PENDING") {
        await cancelUpload(retry.id, adminApiKey);
      }
      const prepared = await createUpload({
        ...(retry ? { assetId: retry.id } : {}),
        key: selectedKey,
        kind: form.kind,
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveContentType(file, extension),
      }, adminApiKey);
      setState({ phase: "uploading", progress: 0, asset: prepared.asset, error: null });
      await uploadAssetFile(prepared.upload, file, {
        signal: abortController.signal,
        onProgress: (progress) => setState((current) => ({ ...current, progress })),
      });
      setState((current) => ({ ...current, phase: "validating", progress: 100 }));
      const completed = await completeUpload(prepared.asset.id, adminApiKey);
      setState({
        phase: completed.status === "READY" ? "ready" : "invalid",
        progress: 100,
        asset: completed,
        error: null,
      });
    } catch (error) {
      setState((current) => ({ ...current, phase: "failed", error }));
    } finally {
      setController(null);
    }
  }

  async function cancel() {
    controller?.abort();
    if (!state.asset) return;
    try {
      const asset = await cancelUpload(state.asset.id, adminApiKey);
      setState({ phase: "cancelled", progress: 0, asset, error: null });
    } catch (error) {
      setState((current) => ({ ...current, phase: "failed", error }));
    }
  }

  return <section className="admin-card">
    <div className="admin-card-header"><div><h2>Upload Asset</h2><p>Upload directly to the active storage provider, then validate actual object metadata.</p></div>{state.asset && <AssetStatus asset={state.asset} />}</div>
    {!capabilities && !state.error && <p className="admin-muted">Loading upload capabilities...</p>}
    {capabilities && !capabilities.directUpload && <p className="admin-muted">Direct upload is not available with the {capabilities.provider} storage provider. Copy files into local storage manually, then create or validate the Asset record.</p>}
    {capabilities?.directUpload && <form className="admin-form" onSubmit={startUpload}>
      <fieldset className="admin-fieldset"><legend>File and key</legend>
        <label><span>File</span><input type="file" onChange={(event) => { const next = event.target.files?.[0] ?? null; setFile(next); setForm((current) => ({ ...current, key: "" })); }} /></label>
        <label><span>Kind</span><select value={form.kind} onChange={(event) => setForm((current) => ({ ...current, kind: event.target.value, key: "" }))}>{["MODEL", "HDR", "IMAGE", "OTHER"].map((kind) => <option key={kind}>{kind}</option>)}</select></label>
        <label><span>Product/environment slug</span><input value={form.slug} onChange={(event) => setForm((current) => ({ ...current, slug: event.target.value, key: "" }))} placeholder="binh-hoa" /></label>
        <label><span>Relative key</span><input value={form.key || recommendedKey} onChange={(event) => setForm((current) => ({ ...current, key: event.target.value }))} placeholder="products/binh-hoa/models/model-v1.glb" /></label>
        {recommendedKey && <p className="admin-muted">Recommended key: <code>{recommendedKey}</code></p>}
      </fieldset>
      {validationError && <p className="admin-error" role="alert">{validationError}</p>}
      {state.phase === "creating" && <p className="admin-muted">Creating upload record...</p>}
      {["uploading", "validating"].includes(state.phase) && <div><progress max="100" value={state.progress} /> <span>{state.phase}: {state.progress}%</span></div>}
      {state.phase === "cancelled" && <p className="admin-muted">Upload cancelled.</p>}
      {state.error && <AdminError error={state.error} />}
      {state.asset && ["ready", "invalid"].includes(state.phase) && <AssetDetails asset={state.asset} />}
      <div className="admin-form-actions">
        <button type="submit" disabled={Boolean(validationError) || ["creating", "uploading", "validating"].includes(state.phase)}>Upload Asset</button>
        {!["uploading", "validating"].includes(state.phase) && (
          <button type="button" onClick={() => onNavigate("/admin/assets")}>Cancel</button>
        )}
        {["uploading", "validating"].includes(state.phase) && <button type="button" onClick={cancel}>Cancel</button>}
        {state.asset && ["invalid", "failed", "cancelled"].includes(state.phase) && <button type="button" onClick={(event) => startUpload(event, state.asset)}>Retry</button>}
        {state.asset && <button type="button" onClick={() => onNavigate(`/admin/assets/${encodeURIComponent(state.asset.id)}/edit`)}>Open Asset</button>}
      </div>
    </form>}
  </section>;
}

export function AssetEditorPage({ adminApiKey, mode, assetId, onNavigate, search }) {
  const [form, setForm] = useState({ key: "", kind: "MODEL" });
  const [asset, setAsset] = useState(null);
  const [state, setState] = useState({ loading: mode === "edit", saving: false, validating: false, deleting: false, error: null });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (mode !== "edit") return;
    const controller = new AbortController();
    loadAdminAsset(assetId, adminApiKey, { signal: controller.signal }).then((item) => { setAsset(item); setForm({ key: item.key, kind: item.kind }); setState((current) => ({ ...current, loading: false })); }).catch((error) => { if (error.name !== "AbortError") setState((current) => ({ ...current, loading: false, error })); });
    return () => controller.abort();
  }, [adminApiKey, assetId, mode]);

  const update = (patch) => setForm((current) => ({ ...current, ...patch }));
  const invalidKey = !form.key.trim() || /^(?:https?:)?\/\//i.test(form.key) || form.key.includes("..") || form.key.includes("\\");

  async function save(event) {
    event.preventDefault();
    if (invalidKey) return;
    setState((current) => ({ ...current, saving: true, error: null }));
    try {
      const saved = mode === "create" ? await createAsset(form, adminApiKey) : await updateAsset(assetId, form, adminApiKey);
      setAsset(saved); setForm({ key: saved.key, kind: saved.kind }); setState((current) => ({ ...current, saving: false }));
      toast("Saved successfully.");
      if (mode === "create") onNavigate(`/admin/assets/${encodeURIComponent(saved.id)}/edit?message=Created successfully.`);
    } catch (error) { setState((current) => ({ ...current, saving: false, error })); }
  }

  async function inspect() {
    setState((current) => ({ ...current, validating: true, error: null }));
    try { const updated = await validateAsset(asset.id, adminApiKey); setAsset(updated); setState((current) => ({ ...current, validating: false })); toast("Validation completed."); }
    catch (error) { setState((current) => ({ ...current, validating: false, error })); }
  }

  async function remove() {
    setShowDeleteConfirm(false);
    setState((current) => ({ ...current, deleting: true, error: null }));
    try { await deleteAsset(asset.id, adminApiKey); onNavigate("/admin/assets?message=Asset deleted."); }
    catch (error) { setState((current) => ({ ...current, deleting: false, error })); }
  }

  return (
    <section className="admin-card">
      {showDeleteConfirm && (
        <ConfirmDialog
          title={`Delete asset "${asset?.key}"?`}
          description="This cannot be undone."
          confirmLabel="Delete"
          confirmVariant="danger"
          onConfirm={remove}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
      <div className="admin-card-header"><div><h2>{mode === "create" ? "Create Asset" : `Edit Asset: ${asset?.key ?? assetId}`}</h2><p>Asset records reference relative storage keys. Upload is intentionally out of scope.</p></div>{asset && <AssetStatus asset={asset} />}</div>
      {state.loading && <FormSkeleton rows={4} />}
      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {state.error && <AdminError error={state.error} />}
      {!state.loading && (
        <form className="admin-form" noValidate onSubmit={save}>
          <fieldset className="admin-fieldset"><legend>Asset</legend><label><span>Storage key</span><input value={form.key} onChange={(event) => update({ key: event.target.value })} placeholder="products/product.glb" /></label><label><span>Kind</span><select value={form.kind} onChange={(event) => update({ kind: event.target.value })}>{["MODEL", "HDR", "IMAGE", "OTHER"].map((kind) => <option key={kind}>{kind}</option>)}</select></label></fieldset>
          {invalidKey && <p className="admin-error" role="alert">Storage key must be a safe relative path.</p>}
          {asset && <AssetDetails asset={asset} />}
          <div className="admin-form-actions">
            <button type="submit" disabled={invalidKey || state.saving}>{state.saving ? "Saving..." : mode === "create" ? "Create Asset" : "Save Changes"}</button>
            <button type="button" onClick={() => onNavigate("/admin/assets")}>
              {mode === "create" ? "Cancel" : "Back to list"}
            </button>
            {asset && <button type="button" disabled={state.validating} onClick={inspect}>{state.validating ? "Validating..." : "Validate Asset"}</button>}
            {asset && <button type="button" className="admin-danger-button" disabled={asset.referencedBy.length > 0 || state.deleting} onClick={() => setShowDeleteConfirm(true)}>{asset.referencedBy.length > 0 ? "Referenced asset cannot be deleted" : state.deleting ? "Deleting..." : "Delete Asset"}</button>}
          </div>
        </form>
      )}
    </section>
  );
}

function AssetDetails({ asset }) {
  return <fieldset className="admin-fieldset"><legend>Inspection</legend><p>Public URL: <code>{asset.publicUrl}</code></p><p>Size: {formatSize(asset.sizeBytes)} | MIME: {asset.mimeType ?? "-"}</p><p>Last validated: {formatDate(asset.lastValidatedAt)}</p><pre className="admin-json-output">{JSON.stringify({ metadata: asset.metadata, validationErrors: asset.validationErrors, referencedBy: asset.referencedBy }, null, 2)}</pre></fieldset>;
}
function formatSize(value) { if (value == null) return "-"; const bytes = Number(value); return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(2)} MB` : `${bytes.toLocaleString()} B`; }
function formatDate(value) { return value ? new Date(value).toLocaleString() : "Never"; }

const EXTENSIONS_BY_KIND = {
  MODEL: [".glb", ".gltf"],
  HDR: [".hdr"],
  IMAGE: [".png", ".jpg", ".jpeg", ".webp"],
  OTHER: null,
};
const CONTENT_TYPE_BY_EXTENSION = {
  ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".hdr": "image/vnd.radiance",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
};

function validateSelectedFile(file, kind, key, capabilities) {
  if (!file) return "Choose a file.";
  if (!key) return "Enter a slug or relative key.";
  if (/^(?:https?:)?\/\//i.test(key) || key.includes("\\") || key.split("/").some((part) => !part || part === "." || part === "..")) return "Storage key must be a safe relative path.";
  const extension = key.slice(key.lastIndexOf(".")).toLowerCase();
  if (EXTENSIONS_BY_KIND[kind] && !EXTENSIONS_BY_KIND[kind].includes(extension)) return `${kind} file extension is not allowed.`;
  if (file.name.slice(file.name.lastIndexOf(".")).toLowerCase() !== extension) return "Filename extension must match the relative key.";
  if (capabilities && file.size > capabilities.maxBytesByKind[kind]) return `${kind} file exceeds the configured size limit.`;
  return null;
}

function suggestAssetKey(kind, slug, filename) {
  const safeSlug = slug.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const extension = filename.slice(filename.lastIndexOf(".")).toLowerCase();
  if (kind === "MODEL") return `products/${safeSlug}/models/model-v1${extension}`;
  if (kind === "HDR") return `environments/${safeSlug}/environment-v1${extension}`;
  if (kind === "IMAGE") return `products/${safeSlug}/images/thumbnail-v1${extension}`;
  return `assets/${safeSlug}/${filename.toLowerCase().replace(/[^a-z0-9._-]+/g, "-")}`;
}

function resolveContentType(file, extension) {
  return CONTENT_TYPE_BY_EXTENSION[extension] ?? file.type ?? "application/octet-stream";
}
