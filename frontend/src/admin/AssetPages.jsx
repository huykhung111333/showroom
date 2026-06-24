import { useCallback, useEffect, useState } from "react";
import { AdminError, ConfirmDialog, FormSkeleton, ListToolbar, Pagination, StatusBadge, useListFilter, usePagination, useToast } from "./AdminCommon";
import {
  createAsset,
  createUpload,
  completeUpload,
  cancelUpload,
  deleteAsset,
  deleteInvalidAssets,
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
];
const STATUS_OPTIONS = [
  { value: "READY",      label: "Ready" },
  { value: "PROCESSING", label: "Processing" },
  { value: "FAILED",     label: "Failed" },
];

export function AssetListPage({ adminApiKey, onNavigate, search }) {
  const [state, setState] = useState({ items: [], loading: true, actionId: null, error: null });
  const [showDeleteInvalidConfirm, setShowDeleteInvalidConfirm] = useState(false);
  const load = useCallback(() => loadAdminAssets(adminApiKey).then((items) => {
    const standaloneItems = items
      .filter((item) => !item.key.startsWith("products/") && item.kind !== "OTHER")
      .map(withDisplayName);
    setState((current) => ({ ...current, items: standaloneItems, loading: false, actionId: null, error: null }));
  }).catch((error) => setState((current) => ({ ...current, loading: false, actionId: null, error }))), [adminApiKey]);
  useEffect(() => { load(); }, [load]);

  const toast = useToast();

  const { query, setQuery, filter: kindFilter, setFilter: setKindFilter, filtered: byKind } =
    useListFilter(state.items, { searchFields: ["_displayName", "key", "mimeType"], filterField: "kind" });
  const { filter: statusFilter, setFilter: setStatusFilter, filtered } =
    useListFilter(byKind, { searchFields: [], filterField: "status" });
  const { page, pageCount, pageItems, goTo } = usePagination(filtered, 20);

  async function validateOne(asset) {
    setState((current) => ({ ...current, actionId: asset.id, error: null }));
    // Optimistic: show PROCESSING while in-flight
    setState((current) => ({ ...current, items: current.items.map((item) => item.id === asset.id ? { ...item, status: "PROCESSING" } : item) }));
    try {
      const updated = await validateAsset(asset.id, adminApiKey);
      setState((current) => ({ ...current, actionId: null, items: current.items.map((item) => item.id === updated.id ? withDisplayName(updated) : item) }));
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

  async function deleteInvalid() {
    setShowDeleteInvalidConfirm(false);
    setState((current) => ({ ...current, actionId: "delete-invalid", error: null }));
    try {
      const result = await deleteInvalidAssets(adminApiKey);
      await load();
      const msg = result.skipped > 0
        ? `Deleted ${result.deleted} invalid assets (${result.skipped} skipped — referenced).`
        : `Deleted ${result.deleted} invalid assets.`;
      toast(msg);
    } catch (error) { setState((current) => ({ ...current, actionId: null, error })); }
  }

  return <section className="admin-card">
    {showDeleteInvalidConfirm && (
      <ConfirmDialog
        title="Delete all invalid assets?"
        description="Deletes all INVALID and MISSING assets that are not referenced. This cannot be undone."
        confirmLabel="Delete invalid"
        confirmVariant="danger"
        onConfirm={deleteInvalid}
        onCancel={() => setShowDeleteInvalidConfirm(false)}
      />
    )}
    <div className="admin-card-header"><div><h2>Assets</h2><p>Inspect storage objects and manage their validation state.</p></div><div className="admin-row-actions"><button type="button" disabled={state.actionId === "all"} onClick={validateAll}>Validate all</button><button type="button" className="admin-danger-button" disabled={state.actionId === "delete-invalid"} onClick={() => setShowDeleteInvalidConfirm(true)}>Delete invalid</button><button type="button" onClick={() => onNavigate("/admin/assets/upload")}>Upload Asset</button></div></div>
    {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
    {state.loading && <p className="admin-muted">Loading assets...</p>}
    {state.error && <AdminError error={state.error} />}
    {!state.loading && !state.error && (
      <>
        <ListToolbar query={query} onQuery={setQuery} filter={kindFilter} onFilter={setKindFilter} filterOptions={KIND_OPTIONS} placeholder="Search by name, key or MIME type…">
          <select className="admin-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="ALL">All statuses</option>
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </ListToolbar>
        {filtered.length === 0 && <p className="admin-muted">No assets found.</p>}
        {filtered.length > 0 && <div className="admin-table-wrapper"><table className="admin-table"><thead><tr><th>Name</th><th>Kind</th><th>Status</th><th>Size</th><th>MIME</th><th>Last validated</th><th>Referenced by</th><th /></tr></thead><tbody>{pageItems.map((asset) => <tr key={asset.id}><td className="admin-table-asset"><span>{asset._displayName}</span>{asset.metadata?.name && <small className="admin-muted" style={{display:"block"}}>{asset.key}</small>}</td><td><StatusBadge status={asset.kind} /></td><td><StatusBadge status={asset.status} /></td><td>{formatSize(asset.sizeBytes)}</td><td>{asset.mimeType ?? "-"}</td><td>{formatDate(asset.lastValidatedAt)}</td><td>{asset.referencedBy.length ? asset.referencedBy.map((ref) => `${ref.type}: ${ref.name}`).join(", ") : "None"}</td><td className="admin-row-actions"><button type="button" disabled={state.actionId === asset.id} onClick={() => validateOne(asset)}>Validate</button><button type="button" onClick={() => onNavigate(`/admin/assets/${encodeURIComponent(asset.id)}/edit`)}>Edit</button></td></tr>)}</tbody></table>
        <Pagination page={page} pageCount={pageCount} goTo={goTo} /></div>}
      </>
    )}
  </section>;
}

export function AssetUploadPage({ adminApiKey, onNavigate }) {
  const [capabilities, setCapabilities] = useState(null);
  const [file, setFile] = useState(null);
  const [slug, setSlug] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", status: "READY" });
  const [state, setState] = useState({ phase: "idle", progress: 0, asset: null, error: null });
  const [controller, setController] = useState(null);

  useEffect(() => {
    loadUploadCapabilities(adminApiKey)
      .then(setCapabilities)
      .catch((error) => setState((s) => ({ ...s, phase: "failed", error })));
  }, [adminApiKey]);

  const ext = file ? file.name.slice(file.name.lastIndexOf(".")).toLowerCase() : "";
  const kind = detectKindFromExt(ext);
  const normalizedSlug = sanitizeFileStem(slug);
  const key = file && normalizedSlug ? buildRelativeKey(kind, normalizedSlug, ext) : "";
  const isUploading = ["creating", "uploading", "validating"].includes(state.phase);
  const maxSizeBytes = capabilities?.maxBytesByKind?.[kind] ?? Number.POSITIVE_INFINITY;
  const sizeTooLarge = !!file && file.size > maxSizeBytes;
  const canSubmit = !!file && !!key && !sizeTooLarge && capabilities?.directUpload && !isUploading && !["ready", "pending"].includes(state.phase);

  function pickFile(f) {
    if (!f) return;
    setFile(f);
    const stem = f.name.slice(0, f.name.lastIndexOf(".") === -1 ? undefined : f.name.lastIndexOf("."));
    setForm((s) => ({ ...s, name: stem }));
    setState({ phase: "idle", progress: 0, asset: null, error: null });
  }

  async function startUpload(e) {
    e.preventDefault();
    if (!canSubmit) return;
    const abortController = new AbortController();
    setController(abortController);
    setState({ phase: "creating", progress: 0, asset: null, error: null });
    try {
      const prepared = await createUpload({
        key,
        kind,
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveContentType(file, ext),
        ...(form.name.trim() ? { name: form.name.trim() } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
      }, adminApiKey);
      setState({ phase: "uploading", progress: 0, asset: prepared.asset, error: null });
      await uploadAssetFile(prepared.upload, file, {
        signal: abortController.signal,
        onProgress: (p) => setState((s) => ({ ...s, progress: p })),
      });
      if (form.status === "READY") {
        setState((s) => ({ ...s, phase: "validating", progress: 100 }));
        const completed = await completeUpload(prepared.asset.id, adminApiKey);
        setState({ phase: completed.status === "READY" ? "ready" : "invalid", progress: 100, asset: completed, error: null });
      } else {
        setState({ phase: "pending", progress: 100, asset: prepared.asset, error: null });
      }
    } catch (error) {
      setState((s) => ({ ...s, phase: "failed", error }));
    } finally {
      setController(null);
    }
  }

  async function abort() {
    controller?.abort();
    if (!state.asset) return;
    try {
      const asset = await cancelUpload(state.asset.id, adminApiKey);
      setState({ phase: "cancelled", progress: 0, asset, error: null });
    } catch (error) {
      setState((s) => ({ ...s, phase: "failed", error }));
    }
  }

  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div><h2>Upload Asset</h2><p>Upload a file directly to storage.</p></div>
        {state.asset && <AssetStatus asset={state.asset} />}
      </div>
      {!capabilities && !state.error && <p className="admin-muted">Loading...</p>}
      {capabilities && !capabilities.directUpload && (
        <p className="admin-muted">Direct upload is not available with the {capabilities.provider} storage provider.</p>
      )}
      {capabilities?.directUpload && (
        <form className="admin-form" onSubmit={startUpload}>
          <div
            className={`asset-drop-zone${isDragOver ? " asset-drop-zone--over" : ""}${file ? " asset-drop-zone--has-file" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={(e) => { e.preventDefault(); setIsDragOver(false); pickFile(e.dataTransfer?.files?.[0]); }}
            onClick={() => { if (!file) document.getElementById("asset-file-input")?.click(); }}
          >
            <input
              id="asset-file-input"
              type="file"
              aria-label="File"
              style={{ display: "none" }}
              accept=".glb,.gltf,.hdr,.png,.jpg,.jpeg,.webp"
              onChange={(e) => pickFile(e.target.files?.[0])}
            />
            {file ? (
              <div className="asset-drop-zone__file">
                <StatusBadge status={kind} />
                <span className="asset-drop-zone__filename">{file.name}</span>
                <span className="admin-muted">{formatSize(file.size)}</span>
                <button type="button" className="admin-link-button" onClick={(e) => { e.stopPropagation(); setFile(null); setState({ phase: "idle", progress: 0, asset: null, error: null }); }}>Remove</button>
              </div>
            ) : (
              <div className="asset-drop-zone__prompt">
                <p>Drag a file here or <button type="button" className="admin-link-button" onClick={(e) => { e.stopPropagation(); document.getElementById("asset-file-input")?.click(); }}>browse</button></p>
                <p className="admin-muted">GLB · HDR · PNG · JPG · WEBP</p>
              </div>
            )}
          </div>

          {file && (
            <fieldset className="admin-fieldset">
              {!normalizedSlug && <p className="admin-error" role="alert">Enter a slug before uploading.</p>}
              {sizeTooLarge && <p className="admin-error" role="alert">File exceeds the configured size limit.</p>}
              <label>
                <span>Product/environment slug</span>
                <input value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="binh hoa" />
              </label>
              <label>
                <span>Relative key</span>
                <input readOnly value={key} />
              </label>
              <label>
                <span>Asset name</span>
                <input value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} placeholder="binh-hoa" />
              </label>
              {key && <p className="admin-muted">Storage key: <code>{key}</code></p>}
              <label>
                <span>Description <span className="admin-muted">(optional)</span></span>
                <textarea value={form.description} onChange={(e) => setForm((s) => ({ ...s, description: e.target.value }))} rows={2} placeholder="Brief notes about this asset" />
              </label>
              <label>
                <span>Status</span>
                <select value={form.status} onChange={(e) => setForm((s) => ({ ...s, status: e.target.value }))}>
                  <option value="READY">Ready — validate and publish</option>
                  <option value="PENDING">Pending — upload only, review later</option>
                </select>
              </label>
            </fieldset>
          )}

          {isUploading && <div className="admin-upload-progress"><progress max="100" value={state.progress} style={{ flex: 1 }} /><span>{state.phase} {state.progress}%</span></div>}
          {state.phase === "cancelled" && <p className="admin-muted">Upload cancelled.</p>}
          {state.phase === "pending" && <p className="admin-muted">File uploaded. Asset is pending — complete it from the asset page.</p>}
          {state.error && <AdminError error={state.error} />}
          {state.asset && ["ready", "invalid"].includes(state.phase) && <AssetDetails asset={state.asset} />}

          <div className="admin-form-actions">
            <button type="submit" disabled={!canSubmit}>Upload Asset</button>
            {!isUploading && <button type="button" onClick={() => onNavigate("/admin/assets")}>Cancel</button>}
            {isUploading && <button type="button" onClick={abort}>Abort</button>}
            {state.asset && ["invalid", "failed", "pending"].includes(state.phase) && (
              <button type="button" onClick={() => onNavigate(`/admin/assets/${encodeURIComponent(state.asset.id)}/edit`)}>Open Asset</button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

export function AssetEditorPage({ adminApiKey, assetId, onNavigate, search }) {
  const [form, setForm] = useState({ name: "", description: "", status: "READY", key: "", kind: "MODEL" });
  const [asset, setAsset] = useState(null);
  const [state, setState] = useState({ loading: true, saving: false, validating: false, completing: false, deleting: false, error: null });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const toast = useToast();

  useEffect(() => {
    const controller = new AbortController();
    loadAdminAsset(assetId, adminApiKey, { signal: controller.signal })
      .then((item) => {
        setAsset(item);
        const meta = item.metadata ?? {};
        setForm({
          name: meta.name ?? "",
          description: meta.description ?? meta.upload?.description ?? "",
          status: item.status,
          key: item.key,
          kind: item.kind,
        });
        setState((s) => ({ ...s, loading: false }));
      })
      .catch((error) => { if (error.name !== "AbortError") setState((s) => ({ ...s, loading: false, error })); });
    return () => controller.abort();
  }, [adminApiKey, assetId]);

  async function save(event) {
    event.preventDefault();
    setState((s) => ({ ...s, saving: true, error: null }));
    try {
      const payload = {
        key: form.key,
        kind: form.kind,
        status: form.status,
        ...(form.name.trim() ? { name: form.name.trim() } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
      };
      const saved = await updateAsset(assetId, payload, adminApiKey);
      setAsset(saved);
      const meta = saved.metadata ?? {};
      setForm({ name: meta.name ?? "", description: meta.description ?? meta.upload?.description ?? "", status: saved.status, key: saved.key, kind: saved.kind });
      setState((s) => ({ ...s, saving: false }));
      toast("Saved successfully.");
    } catch (error) { setState((s) => ({ ...s, saving: false, error })); }
  }

  async function inspect() {
    setState((s) => ({ ...s, validating: true, error: null }));
    try {
      const updated = await validateAsset(asset.id, adminApiKey);
      setAsset(updated);
      setForm((s) => ({ ...s, status: updated.status }));
      setState((s) => ({ ...s, validating: false }));
      toast("Validation completed.");
    } catch (error) { setState((s) => ({ ...s, validating: false, error })); }
  }

  async function complete() {
    setState((s) => ({ ...s, completing: true, error: null }));
    try {
      const completed = await completeUpload(asset.id, adminApiKey);
      setAsset(completed);
      setForm((s) => ({ ...s, status: completed.status }));
      setState((s) => ({ ...s, completing: false }));
      toast(`Upload completed — status: ${completed.status}.`);
    } catch (error) { setState((s) => ({ ...s, completing: false, error })); }
  }

  async function remove() {
    setShowDeleteConfirm(false);
    setState((s) => ({ ...s, deleting: true, error: null }));
    try { await deleteAsset(asset.id, adminApiKey); onNavigate("/admin/assets?message=Asset deleted."); }
    catch (error) { setState((s) => ({ ...s, deleting: false, error })); }
  }

  const hasStagedUpload = asset?.status === "PENDING" && !!asset?.metadata?.upload?.uploadKey;
  const invalidKey = !form.key.trim() || /^(?:https?:)?\/\//i.test(form.key) || form.key.includes("..") || form.key.includes("\\");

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
      <div className="admin-card-header">
        <div><h2>Edit Asset</h2><p>{asset?.key ?? assetId}</p></div>
        {asset && <AssetStatus asset={asset} />}
      </div>
      {state.loading && <FormSkeleton rows={4} />}
      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {state.error && <AdminError error={state.error} />}
      {!state.loading && (
        <form className="admin-form" noValidate onSubmit={save}>
          <fieldset className="admin-fieldset">
            <label>
              <span>Asset name</span>
              <input value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} placeholder="binh-hoa" />
            </label>
            <label>
              <span>Description <span className="admin-muted">(optional)</span></span>
              <textarea value={form.description} onChange={(e) => setForm((s) => ({ ...s, description: e.target.value }))} rows={2} placeholder="Brief notes about this asset" />
            </label>
            <label>
              <span>Status</span>
              <select value={form.status} onChange={(e) => setForm((s) => ({ ...s, status: e.target.value }))}>
                <option value="READY">Ready</option>
                <option value="PENDING">Pending</option>
                <option value="INVALID">Invalid</option>
                <option value="MISSING">Missing</option>
              </select>
            </label>
          </fieldset>
          <fieldset className="admin-fieldset">
            <legend>Storage</legend>
            <label>
              <span>Key</span>
              <input value={form.key} onChange={(e) => setForm((s) => ({ ...s, key: e.target.value }))} placeholder="models/product.glb" />
            </label>
            {invalidKey && <p className="admin-error" role="alert">Storage key must be a safe relative path.</p>}
            <label>
              <span>Kind</span>
              <select value={form.kind} onChange={(e) => setForm((s) => ({ ...s, kind: e.target.value }))}>
                {["MODEL", "HDR", "IMAGE", "OTHER"].map((k) => <option key={k}>{k}</option>)}
              </select>
            </label>
          </fieldset>
          {asset && <AssetDetails asset={asset} />}
          <div className="admin-form-actions">
            <button type="submit" disabled={invalidKey || state.saving}>{state.saving ? "Saving…" : "Save Changes"}</button>
            <button type="button" onClick={() => onNavigate("/admin/assets")}>Back to list</button>
            <button type="button" disabled={state.validating} onClick={inspect}>{state.validating ? "Validating…" : "Validate Asset"}</button>
            {hasStagedUpload && (
              <button type="button" disabled={state.completing} onClick={complete}>{state.completing ? "Completing…" : "Complete upload"}</button>
            )}
            <button type="button" className="admin-danger-button" disabled={asset.referencedBy.length > 0 || state.deleting} onClick={() => setShowDeleteConfirm(true)}>
              {asset.referencedBy.length > 0 ? "Referenced — cannot delete" : state.deleting ? "Deleting…" : "Delete Asset"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function AssetCreatePage({ adminApiKey, onNavigate }) {
  const [form, setForm] = useState({ key: "", kind: "MODEL", status: "READY", name: "", description: "" });
  const [state, setState] = useState({ saving: false, error: null });

  async function save(event) {
    event.preventDefault();
    setState({ saving: true, error: null });
    try {
      const asset = await createAsset({ key: form.key.trim(), kind: form.kind }, adminApiKey);
      onNavigate(`/admin/assets/${encodeURIComponent(asset.id)}/edit?message=Created successfully.`);
    } catch (error) {
      setState({ saving: false, error });
    }
  }

  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div><h2>Create Asset</h2><p>Register an existing storage object.</p></div>
      </div>
      {state.error && <AdminError error={state.error} />}
      <form className="admin-form" onSubmit={save}>
        <fieldset className="admin-fieldset">
          <label>
            <span>Storage key</span>
            <input value={form.key} onChange={(e) => setForm((s) => ({ ...s, key: e.target.value }))} placeholder="models/product.glb" />
          </label>
          <label>
            <span>Kind</span>
            <select value={form.kind} onChange={(e) => setForm((s) => ({ ...s, kind: e.target.value }))}>
              {["MODEL", "HDR", "IMAGE", "OTHER"].map((kind) => <option key={kind}>{kind}</option>)}
            </select>
          </label>
          <label>
            <span>Status</span>
            <select value={form.status} onChange={(e) => setForm((s) => ({ ...s, status: e.target.value }))}>
              {["READY", "PENDING", "INVALID", "MISSING"].map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
          <label>
            <span>Asset name</span>
            <input value={form.name} onChange={(e) => setForm((s) => ({ ...s, name: e.target.value }))} />
          </label>
          <label>
            <span>Description</span>
            <textarea value={form.description} onChange={(e) => setForm((s) => ({ ...s, description: e.target.value }))} rows={2} />
          </label>
        </fieldset>
        <div className="admin-form-actions">
          <button type="submit" disabled={state.saving || !form.key.trim()}>{state.saving ? "Creating..." : "Create Asset"}</button>
          <button type="button" onClick={() => onNavigate("/admin/assets")}>Cancel</button>
        </div>
      </form>
    </section>
  );
}

function AssetDetails({ asset }) {
  return <fieldset className="admin-fieldset"><legend>Inspection</legend><p>Public URL: <code>{asset.publicUrl}</code></p><p>Size: {formatSize(asset.sizeBytes)} | MIME: {asset.mimeType ?? "-"}</p><p>Last validated: {formatDate(asset.lastValidatedAt)}</p><pre className="admin-json-output">{JSON.stringify({ metadata: asset.metadata, validationErrors: asset.validationErrors, referencedBy: asset.referencedBy }, null, 2)}</pre></fieldset>;
}
function formatSize(value) { if (value == null) return "-"; const bytes = Number(value); return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(2)} MB` : `${bytes.toLocaleString()} B`; }
function formatDate(value) { return value ? new Date(value).toLocaleString() : "Never"; }

const CONTENT_TYPE_BY_EXTENSION = {
  ".glb": "model/gltf-binary", ".gltf": "model/gltf+json", ".hdr": "image/vnd.radiance",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp",
};


function detectKindFromExt(ext) {
  if ([".glb", ".gltf"].includes(ext)) return "MODEL";
  if (ext === ".hdr") return "HDR";
  if ([".png", ".jpg", ".jpeg", ".webp"].includes(ext)) return "IMAGE";
  return "OTHER";
}

function buildRelativeKey(kind, slug, extension) {
  if (kind === "MODEL") return `products/${slug}/models/model-v1${extension || ".glb"}`;
  if (kind === "HDR") return `environments/${slug}/environment${extension || ".hdr"}`;
  if (kind === "IMAGE") return `public/images/${slug}${extension || ""}`;
  return `public/${slug}${extension || ""}`;
}

function resolveContentType(file, extension) {
  return CONTENT_TYPE_BY_EXTENSION[extension] ?? file.type ?? "application/octet-stream";
}

function sanitizeFileStem(filename) {
  const dot = filename?.lastIndexOf(".");
  const name = dot > 0 ? filename.slice(0, dot) : (filename ?? "");
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function withDisplayName(item) {
  return { ...item, _displayName: item.metadata?.name || item.key };
}
