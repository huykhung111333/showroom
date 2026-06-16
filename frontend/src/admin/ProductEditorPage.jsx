import { useEffect, useMemo, useRef, useState } from "react";
import { AdminError, CollapsibleSection, ConfirmDialog, FormSkeleton, ValidationSummary, useNavigationGuard, useDraftRecovery, useToast } from "./AdminCommon";
import {
  cancelUpload,
  completeUpload,
  createUpload,
  createProductWithConfig,
  deleteProduct,
  loadAdminAssets,
  loadAdminProductConfig,
  loadUploadCapabilities,
  replaceProductModelAsset,
  updateProductConfig,
  uploadAssetFile,
  validateAsset,
} from "./adminApi";
import {
  BasicProductFields,
  ColorsEditor,
  HotspotsEditor,
  MaterialsEditor,
  TourStepsEditor,
} from "./ProductEditors";
import {
  buildProductPayload,
  createEmptyProductForm,
  mapProductConfigToForm,
  validateProductForm,
} from "./productEditorModel";

export function ProductEditorPage({ adminApiKey, mode, onNavigate, productId, search }) {
  const [form, setForm] = useState(createEmptyProductForm);
  const [state, setState] = useState({ loading: mode === "edit", saving: false, deleting: false, error: null });
  const [assets, setAssets] = useState([]);
  const [validatingAssetId, setValidatingAssetId] = useState(null);
  const [modelUpload, setModelUpload] = useState({ capabilities: null, file: null, phase: "idle", progress: 0, asset: null, error: null });
  const [replaceState, setReplaceState] = useState({ selectedAssetId: "", replacing: false, error: null, previousAsset: null });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const savedFormRef = useRef(mode === "create" ? createEmptyProductForm() : null);
  const uploadControllerRef = useRef(null);
  const toast = useToast();
  const { save: saveDraft, clear: clearDraft, load: loadDraft } = useDraftRecovery(productId ?? "new");
  const [draftPrompt, setDraftPrompt] = useState(null);
  const { fieldErrors, formErrors } = useMemo(() => validateProductForm(form), [form]);
  const hasErrors = Object.values(fieldErrors).some(Boolean) || formErrors.length > 0;
  const isDirty = useMemo(
    () => savedFormRef.current ? JSON.stringify(form) !== JSON.stringify(savedFormRef.current) : false,
    [form],
  );
  const { pendingPath, confirmLeave, cancelLeave } = useNavigationGuard(isDirty, onNavigate);
  const update = (patch) => setForm((current) => ({ ...current, ...patch }));
  const modelUploadKey = useMemo(
    () => suggestModelAssetKey(form.id || form.name, modelUpload.file?.name),
    [form.id, form.name, modelUpload.file],
  );
  const modelUploadError = validateModelUpload(modelUpload.file, modelUploadKey, modelUpload.capabilities);

  useEffect(() => {
    if (mode !== "edit") return;
    const controller = new AbortController();
    loadAdminProductConfig(productId, adminApiKey, { signal: controller.signal })
      .then((config) => {
        const loaded = mapProductConfigToForm(config);
        setForm(loaded);
        savedFormRef.current = loaded;
        setState((current) => ({ ...current, loading: false, error: null }));
      })
      .catch((error) => { if (error.name !== "AbortError") setState((current) => ({ ...current, loading: false, error })); });
    return () => controller.abort();
  }, [adminApiKey, mode, productId]);

  useEffect(() => {
    const controller = new AbortController();
    loadAdminAssets(adminApiKey, { kind: "MODEL", signal: controller.signal })
      .then(setAssets)
      .catch((error) => { if (error.name !== "AbortError") setState((current) => ({ ...current, error })); });
    return () => controller.abort();
  }, [adminApiKey]);

  useEffect(() => {
    const controller = new AbortController();
    loadUploadCapabilities(adminApiKey, { signal: controller.signal })
      .then((capabilities) => setModelUpload((current) => ({ ...current, capabilities, error: null })))
      .catch((error) => {
        if (error.name !== "AbortError") setModelUpload((current) => ({ ...current, error }));
      });
    return () => controller.abort();
  }, [adminApiKey]);

  useEffect(() => {
    const id = setInterval(() => saveDraft(form), 30_000);
    return () => clearInterval(id);
  }, [form, saveDraft]);

  useEffect(() => {
    if (state.loading) return;
    const saved = loadDraft();
    const AGE_24H = 24 * 60 * 60 * 1000;
    if (saved && Date.now() - saved.ts < AGE_24H) setDraftPrompt(saved);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.loading]);

  async function inspectAsset(asset) {
    setValidatingAssetId(asset.id);
    try {
      const updated = await validateAsset(asset.id, adminApiKey);
      setAssets((current) => current.map((item) => item.id === updated.id ? updated : item));
      update({ modelAsset: updated });
      toast("Model asset validation completed.");
      setState((current) => ({ ...current, error: null }));
    } catch (error) { setState((current) => ({ ...current, error })); }
    finally { setValidatingAssetId(null); }
  }

  async function uploadModelAsset() {
    if (modelUploadError || !modelUpload.file) return;
    const file = modelUpload.file;
    const extension = getExtension(modelUploadKey);
    const controller = new AbortController();
    uploadControllerRef.current = controller;
    setModelUpload((current) => ({ ...current, phase: "creating", progress: 0, asset: null, error: null }));
    try {
      const prepared = await createUpload({
        key: modelUploadKey,
        kind: "MODEL",
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveModelContentType(file, extension),
      }, adminApiKey);
      setModelUpload((current) => ({ ...current, phase: "uploading", progress: 0, asset: prepared.asset }));
      await uploadAssetFile(prepared.upload, file, {
        signal: controller.signal,
        onProgress: (progress) => setModelUpload((current) => ({ ...current, progress })),
      });
      setModelUpload((current) => ({ ...current, phase: "validating", progress: 100 }));
      const completed = await completeUpload(prepared.asset.id, adminApiKey);
      setAssets((current) => upsertAsset(current, completed));
      update({ modelKey: completed.key, modelAsset: completed });
      setModelUpload((current) => ({
        ...current,
        phase: completed.status === "READY" ? "ready" : "invalid",
        progress: 100,
        asset: completed,
        error: null,
      }));
      toast(completed.status === "READY" ? "Model uploaded and selected." : "Model uploaded but needs review.");
    } catch (error) {
      if (error.name !== "AbortError") {
        setModelUpload((current) => ({ ...current, phase: "failed", error }));
      }
    } finally {
      uploadControllerRef.current = null;
    }
  }

  async function cancelModelUpload() {
    uploadControllerRef.current?.abort();
    const asset = modelUpload.asset;
    if (!asset || !["creating", "uploading", "validating"].includes(modelUpload.phase)) {
      setModelUpload((current) => ({ ...current, phase: "cancelled" }));
      return;
    }
    try {
      const cancelled = await cancelUpload(asset.id, adminApiKey);
      setAssets((current) => upsertAsset(current, cancelled));
      setModelUpload((current) => ({ ...current, phase: "cancelled", asset: cancelled, progress: 0, error: null }));
    } catch (error) {
      setModelUpload((current) => ({ ...current, phase: "failed", error }));
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (hasErrors) return;
    setState((current) => ({ ...current, saving: true, error: null }));
    try {
      const payload = buildProductPayload(form);
      const saved = mode === "create"
        ? await createProductWithConfig(payload, adminApiKey)
        : await updateProductConfig(productId, Object.fromEntries(Object.entries(payload).filter(([key]) => key !== "id")), adminApiKey);
      const refreshed = await loadAdminProductConfig(saved.id, adminApiKey);
      const newForm = mapProductConfigToForm(refreshed);
      setForm(newForm);
      savedFormRef.current = newForm;
      setState((current) => ({ ...current, saving: false }));
      clearDraft();
      toast("Saved successfully.");
      if (mode === "create") onNavigate(`/admin/products/${saved.id}/edit?message=Created successfully.`);
    } catch (error) {
      setState((current) => ({ ...current, saving: false, error }));
    }
  }

  async function replaceModelAsset() {
    if (!replaceState.selectedAssetId) return;
    setReplaceState((curr) => ({ ...curr, replacing: true, error: null }));
    try {
      const result = await replaceProductModelAsset(productId, replaceState.selectedAssetId, adminApiKey);
      const refreshed = await loadAdminProductConfig(productId, adminApiKey);
      setForm(mapProductConfigToForm(refreshed));
      setReplaceState({ selectedAssetId: "", replacing: false, error: null, previousAsset: result.previousAsset });
    } catch (error) {
      setReplaceState((curr) => ({ ...curr, replacing: false, error }));
    }
  }

  async function rollbackModelAsset() {
    if (!replaceState.previousAsset) return;
    setReplaceState((curr) => ({ ...curr, replacing: true, error: null }));
    try {
      await replaceProductModelAsset(productId, replaceState.previousAsset.id, adminApiKey);
      const refreshed = await loadAdminProductConfig(productId, adminApiKey);
      setForm(mapProductConfigToForm(refreshed));
      setReplaceState({ selectedAssetId: "", replacing: false, error: null, previousAsset: null });
    } catch (error) {
      setReplaceState((curr) => ({ ...curr, replacing: false, error }));
    }
  }

  async function remove() {
    setShowDeleteConfirm(false);
    setState((current) => ({ ...current, deleting: true, error: null }));
    try { await deleteProduct(productId, adminApiKey); onNavigate("/admin/products?message=Product deleted."); }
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
          title={`Delete product "${productId}"?`}
          description="This will delete the product and all nested metadata. This cannot be undone."
          confirmLabel="Delete"
          confirmVariant="danger"
          onConfirm={remove}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
      <div className="admin-card-header">
        <div>
          <h2>{mode === "create" ? "Create Product" : `Edit Product: ${productId}`}</h2>
          <p>Structured mode is the source of truth. Advanced JSON is applied only after validation.</p>
        </div>
        {form.id && <a href={`/showroom/${encodeURIComponent(form.id)}`} target="_blank" rel="noreferrer">Open showroom</a>}
      </div>
      {state.loading && <FormSkeleton rows={5} />}
      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {state.error && <AdminError error={state.error} />}
      {draftPrompt && (
        <div className="admin-draft-recovery-bar">
          <span>Unsaved draft from {new Date(draftPrompt.ts).toLocaleTimeString()} found.</span>
          <button type="button" onClick={() => { setForm(draftPrompt.form); setDraftPrompt(null); }}>Restore</button>
          <button type="button" onClick={() => { clearDraft(); setDraftPrompt(null); }}>Dismiss</button>
        </div>
      )}
      {!state.loading && (
        <form className="admin-form" noValidate onSubmit={submit}>
          <CollapsibleSection title="Basic Info" defaultOpen>
            <BasicProductFields
              assets={assets}
              fieldErrors={fieldErrors}
              form={form}
              mode={mode}
              modelUploadSlot={(
                <ModelUploadField
                  capabilities={modelUpload.capabilities}
                  error={modelUpload.error}
                  file={modelUpload.file}
                  phase={modelUpload.phase}
                  progress={modelUpload.progress}
                  selectedKey={modelUploadKey}
                  validationError={modelUploadError}
                  onCancel={cancelModelUpload}
                  onFile={(file) => setModelUpload((current) => ({ ...current, file, phase: "idle", progress: 0, asset: null, error: null }))}
                  onUpload={uploadModelAsset}
                />
              )}
              onValidateAsset={inspectAsset}
              update={update}
              validating={Boolean(validatingAssetId)}
            />
          </CollapsibleSection>
          <CollapsibleSection title="Colors" badge={form.colors.length}>
            <ColorsEditor form={form} update={update} />
          </CollapsibleSection>
          <CollapsibleSection title="Materials" badge={form.materials.length}>
            <MaterialsEditor form={form} update={update} />
          </CollapsibleSection>
          <CollapsibleSection title="Hotspots" badge={form.hotspots.length}>
            <HotspotsEditor form={form} update={update} />
          </CollapsibleSection>
          <CollapsibleSection title="Tour Steps" badge={form.tourSteps.length}>
            <TourStepsEditor form={form} update={update} />
          </CollapsibleSection>
          {mode === "edit" && (
            <fieldset className="admin-fieldset">
              <legend>Replace Model Asset</legend>
              <p className="admin-hint">Atomically swap the model asset reference. The old asset is not deleted — it can be rolled back or cleaned up separately.</p>
              {replaceState.previousAsset && <p className="admin-success">Replaced — previous asset: <code>{replaceState.previousAsset.key}</code> <button type="button" disabled={replaceState.replacing} onClick={rollbackModelAsset}>{replaceState.replacing ? "Rolling back..." : "Rollback"}</button></p>}
              {replaceState.error && <AdminError error={replaceState.error} />}
              <label><span>Replace with READY MODEL asset</span><select value={replaceState.selectedAssetId} onChange={(e) => setReplaceState((curr) => ({ ...curr, selectedAssetId: e.target.value, error: null }))}><option value="">Select a READY asset...</option>{assets.filter((a) => a.status === "READY").map((a) => <option key={a.id} value={a.id}>{a.key}</option>)}</select></label>
              <div className="admin-form-actions"><button type="button" disabled={!replaceState.selectedAssetId || replaceState.replacing} onClick={replaceModelAsset}>{replaceState.replacing ? "Replacing..." : "Replace Asset"}</button></div>
            </fieldset>
          )}
          <ValidationSummary errors={formErrors} />
          <div className="admin-form-actions">
            <button type="submit" disabled={state.saving || state.deleting || hasErrors}>
              {state.saving ? "Saving..." : mode === "create" ? "Create Product" : "Save Changes"}
            </button>
            <button type="button" onClick={() => onNavigate("/admin/products")}>
              {mode === "create" ? "Cancel" : "Back to list"}
            </button>
            {mode === "edit" && (
              <button type="button" className="admin-danger-button" disabled={state.saving || state.deleting} onClick={() => setShowDeleteConfirm(true)}>
                {state.deleting ? "Deleting..." : "Delete Product"}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

function ModelUploadField({ capabilities, error, file, phase, progress, selectedKey, validationError, onCancel, onFile, onUpload }) {
  const busy = ["creating", "uploading", "validating"].includes(phase);
  if (!capabilities && !error) return <p className="admin-muted">Checking upload support...</p>;
  if (capabilities && !capabilities.directUpload) {
    return <p className="admin-muted">Direct upload is not available for this storage provider. Use Assets &gt; Upload Asset, then select the MODEL asset here.</p>;
  }
  return (
    <div className="admin-inline-upload">
      <div className="admin-inline-upload-grid">
        <label>
          <span>Upload model file</span>
          <input type="file" accept=".glb,.gltf" disabled={busy} onChange={(event) => onFile(event.target.files?.[0] ?? null)} />
        </label>
        <div className="admin-upload-status">
          <span className="admin-muted">{file ? file.name : "No file selected"}</span>
          <button type="button" disabled={busy || !file || Boolean(validationError)} onClick={onUpload}>
            {busy ? "Uploading..." : "Upload and select"}
          </button>
          {phase === "uploading" && <button type="button" onClick={onCancel}>Cancel</button>}
        </div>
      </div>
      {selectedKey && <p className="admin-muted">Will upload to <code>{selectedKey}</code></p>}
      {busy && <div className="admin-upload-progress"><progress max="100" value={progress} /><span>{phase}: {progress}%</span></div>}
      {phase === "ready" && <p className="admin-success">Model uploaded and selected for this product.</p>}
      {phase === "invalid" && <p className="admin-error" role="alert">Upload completed, but validation did not mark this model READY.</p>}
      {phase === "cancelled" && <p className="admin-muted">Upload cancelled.</p>}
      {validationError && <p className="admin-field-error" role="alert">{validationError}</p>}
      {error && <AdminError error={error} />}
    </div>
  );
}

function suggestModelAssetKey(slugSource, filename) {
  if (!filename) return "";
  const slug = (slugSource ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug) return "";
  return `products/${slug}/models/model-v1${getExtension(filename)}`;
}

function validateModelUpload(file, key, capabilities) {
  if (!file) return null;
  if (!key) return "Enter an ID / slug before uploading a model.";
  if (!isSafeRelativeKey(key)) return "Model key must be a safe relative path.";
  const extension = getExtension(key);
  if (![".glb", ".gltf"].includes(extension)) return "Model file must be .glb or .gltf.";
  if (getExtension(file.name) !== extension) return "Filename extension must match the generated model key.";
  if (capabilities?.maxBytesByKind?.MODEL && file.size > capabilities.maxBytesByKind.MODEL) {
    return "MODEL file exceeds the configured size limit.";
  }
  return null;
}

function isSafeRelativeKey(key) {
  return !/^(?:https?:)?\/\//i.test(key)
    && !key.includes("\\")
    && key.split("/").every((part) => part && part !== "." && part !== "..");
}

function getExtension(filename) {
  const index = filename?.lastIndexOf(".") ?? -1;
  return index >= 0 ? filename.slice(index).toLowerCase() : "";
}

function resolveModelContentType(file, extension) {
  if (extension === ".glb") return "model/gltf-binary";
  if (extension === ".gltf") return "model/gltf+json";
  return file.type || "application/octet-stream";
}

function upsertAsset(assets, asset) {
  return assets.some((item) => item.id === asset.id)
    ? assets.map((item) => item.id === asset.id ? asset : item)
    : [asset, ...assets];
}
