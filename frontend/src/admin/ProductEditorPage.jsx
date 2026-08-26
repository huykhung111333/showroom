import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AdminError, CollapsibleSection, ConfirmDialog, FormSkeleton, ValidationSummary, useNavigationGuard, useDraftRecovery, useToast } from "./AdminCommon";
import {
  cancelUpload,
  completeUpload,
  createUpload,
  deleteProduct,
  loadAdminAssetsPage,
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
import { mergeProductModelAssetPages } from "./productModelAssetCatalog";

export function ProductEditorPage({
  adminApiKey,
  onDocumentTitleChange,
  onNavigate,
  productId,
  search,
}) {
  const { t, i18n } = useTranslation("admin");
  const [form, setForm] = useState(createEmptyProductForm);
  const [state, setState] = useState({ loading: true, saving: false, deleting: false, error: null });
  const [assets, setAssets] = useState([]);
  const [initialModelKey, setInitialModelKey] = useState(null);
  const [validatingAssetId, setValidatingAssetId] = useState(null);
  const [modelUpload, setModelUpload] = useState({ capabilities: null, file: null, phase: "idle", progress: 0, asset: null, error: null });
  const [replaceState, setReplaceState] = useState({ selectedAssetId: "", replacing: false, error: null, previousAsset: null });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const savedFormRef = useRef(null);
  const formRef = useRef(form);
  const uploadControllerRef = useRef(null);
  const toast = useToast();
  const { save: saveDraft, clear: clearDraft, load: loadDraft } = useDraftRecovery(productId);
  const [draftPrompt, setDraftPrompt] = useState(null);
  const { fieldErrors, formErrors } = useMemo(() => validateProductForm(form), [form]);
  const hasErrors = Object.values(fieldErrors).some(Boolean) || formErrors.length > 0;
  const isDirty = useMemo(
    () => savedFormRef.current ? JSON.stringify(form) !== JSON.stringify(savedFormRef.current) : false,
    [form],
  );
  // Keep formRef current so the auto-save interval captures the latest form
  // without resetting its 30-second window on every keystroke.
  useEffect(() => { formRef.current = form; }, [form]);
  useEffect(() => {
    onDocumentTitleChange?.(!state.loading ? form.name : null);
  }, [form.name, onDocumentTitleChange, state.loading]);
  const { pendingPath, confirmLeave, cancelLeave } = useNavigationGuard(isDirty, onNavigate);
  const update = (patch) => setForm((current) => ({ ...current, ...patch }));
  const modelUploadKey = useMemo(
    () => suggestModelAssetKey(form.id || form.name, modelUpload.file?.name),
    [form.id, form.name, modelUpload.file],
  );
  const modelUploadError = validateModelUpload(t, modelUpload.file, modelUploadKey, modelUpload.capabilities);

  useEffect(() => {
    const controller = new AbortController();
    loadAdminProductConfig(productId, adminApiKey, { signal: controller.signal })
      .then((config) => {
        const loaded = mapProductConfigToForm(config);
        setForm(loaded);
        setInitialModelKey(loaded.modelKey ?? "");
        savedFormRef.current = loaded;
        setState((current) => ({ ...current, loading: false, error: null }));
      })
      .catch((error) => { if (error.name !== "AbortError") setState((current) => ({ ...current, loading: false, error })); });
    return () => controller.abort();
  }, [adminApiKey, productId]);

  useEffect(() => {
    if (initialModelKey === null) return undefined;
    const controller = new AbortController();
    let active = true;
    async function loadModelAssets() {
      try {
        const firstPage = await loadAdminAssetsPage(adminApiKey, {
          kind: "MODEL",
          limit: 100,
          signal: controller.signal,
        });
        const currentModelPage = initialModelKey && !firstPage.data.some((asset) => asset.key === initialModelKey)
          ? await loadAdminAssetsPage(adminApiKey, {
              kind: "MODEL",
              q: initialModelKey,
              limit: 100,
              signal: controller.signal,
            })
          : [];
        if (active) setAssets(mergeProductModelAssetPages(firstPage.data, currentModelPage.data));
      } catch (error) {
        if (error.name !== "AbortError" && active) setState((current) => ({ ...current, error }));
      }
    }
    void loadModelAssets();
    return () => {
      active = false;
      controller.abort();
    };
  }, [adminApiKey, initialModelKey]);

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
    const id = setInterval(() => saveDraft(formRef.current), 30_000);
    return () => clearInterval(id);
  }, [saveDraft]);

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
      toast(t("productEdit.toastModelValidated"));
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
      toast(completed.status === "READY" ? t("productEdit.toastModelUploaded") : t("productEdit.toastModelNeedsReview"));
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
      const saved = await updateProductConfig(productId, Object.fromEntries(Object.entries(payload).filter(([k]) => k !== "id")), adminApiKey);
      const refreshed = await loadAdminProductConfig(saved.id, adminApiKey);
      const newForm = mapProductConfigToForm(refreshed);
      setForm(newForm);
      savedFormRef.current = newForm;
      setState((current) => ({ ...current, saving: false }));
      clearDraft();
      toast(t("assets.toastSaved"));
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
    try {
      await deleteProduct(productId, adminApiKey);
      onNavigate(`/admin/products?message=${encodeURIComponent(t("productEdit.toastProductDeleted"))}`);
    }
    catch (error) { setState((current) => ({ ...current, deleting: false, error })); }
  }

  return (
    <section className="admin-card">
      {pendingPath && (
        <ConfirmDialog
          title={t("productEdit.leaveDialogTitle")}
          description={t("productEdit.leaveDialogDesc")}
          confirmLabel={t("productEdit.leaveConfirm")}
          confirmVariant="danger"
          onConfirm={confirmLeave}
          onCancel={cancelLeave}
        />
      )}
      {showDeleteConfirm && (
        <ConfirmDialog
          title={t("productEdit.deleteProductTitle", { id: productId })}
          description={t("productEdit.deleteProductDesc")}
          confirmLabel={t("assets.deleteConfirm")}
          confirmVariant="danger"
          onConfirm={remove}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
      <div className="admin-card-header">
        <div>
          <h2>{t("productEdit.heading", { id: productId })}</h2>
          <p>{t("productEdit.tagline")}</p>
        </div>
        {form.id && <a href={`/showroom/${encodeURIComponent(form.id)}`} target="_blank" rel="noreferrer">{t("products.openShowroom")}</a>}
      </div>
      {state.loading && <FormSkeleton rows={5} />}
      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {state.error && <AdminError error={state.error} />}
      {draftPrompt && (
        <div className="admin-draft-recovery-bar">
          <span>{t("productEdit.draftFound", { time: new Date(draftPrompt.ts).toLocaleTimeString(i18n.language) })}</span>
          <button type="button" onClick={() => { setForm(draftPrompt.form); setDraftPrompt(null); }}>{t("productEdit.restore")}</button>
          <button type="button" onClick={() => { clearDraft(); setDraftPrompt(null); }}>{t("actions.dismiss", { ns: "common" })}</button>
        </div>
      )}
      {!state.loading && (
        <form className="admin-form" noValidate onSubmit={submit}>
          <CollapsibleSection title={t("productForm.basicInfoLegend")} defaultOpen>
            <BasicProductFields
              assets={assets}
              fieldErrors={fieldErrors}
              form={form}
              mode="edit"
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
          <CollapsibleSection title={t("productForm.colorsLegend")} badge={form.colors.length}>
            <ColorsEditor form={form} update={update} />
          </CollapsibleSection>
          <CollapsibleSection title={t("productForm.materialsLegend")} badge={form.materials.length}>
            <MaterialsEditor form={form} update={update} />
          </CollapsibleSection>
          <CollapsibleSection title={t("productForm.hotspotsLegend")} badge={form.hotspots.length}>
            <HotspotsEditor form={form} update={update} />
          </CollapsibleSection>
          <CollapsibleSection title={t("productForm.tourStepsLegend")} badge={form.tourSteps.length}>
            <TourStepsEditor form={form} update={update} />
          </CollapsibleSection>
          <fieldset className="admin-fieldset">
              <legend>{t("productEdit.replaceModelLegend")}</legend>
              <p className="admin-hint">{t("productEdit.replaceModelHint")}</p>
              {isDirty && <p className="admin-error" role="alert">{t("productEdit.unsavedChangesWarning")}</p>}
              {replaceState.previousAsset && <p className="admin-success">{t("productEdit.replacedPreviousAsset")} <code>{replaceState.previousAsset.key}</code> <button type="button" disabled={replaceState.replacing} onClick={rollbackModelAsset}>{replaceState.replacing ? t("productEdit.rollingBack") : t("productEdit.rollback")}</button></p>}
              {replaceState.error && <AdminError error={replaceState.error} />}
              <label><span>{t("productEdit.replaceWithReadyLabel")}</span><select value={replaceState.selectedAssetId} onChange={(e) => setReplaceState((curr) => ({ ...curr, selectedAssetId: e.target.value, error: null }))}><option value="">{t("productEdit.selectReadyAssetOption")}</option>{assets.filter((a) => a.status === "READY").map((a) => <option key={a.id} value={a.id}>{a.key}</option>)}</select></label>
              <div className="admin-form-actions"><button type="button" disabled={!replaceState.selectedAssetId || replaceState.replacing} onClick={replaceModelAsset}>{replaceState.replacing ? t("productEdit.replacing") : t("productEdit.replaceAsset")}</button></div>
            </fieldset>
          <ValidationSummary errors={formErrors} />
          <div className="admin-form-actions">
            <button type="submit" disabled={state.saving || state.deleting || hasErrors}>
              {state.saving ? t("assets.saving") : t("assets.saveChanges")}
            </button>
            <button type="button" onClick={() => onNavigate("/admin/products")}>{t("assets.backToList")}</button>
            <button type="button" className="admin-danger-button" disabled={state.saving || state.deleting} onClick={() => setShowDeleteConfirm(true)}>
              {state.deleting ? t("productEdit.deleting") : t("productEdit.deleteProductButton")}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

function ModelUploadField({ capabilities, error, file, phase, progress, selectedKey, validationError, onCancel, onFile, onUpload }) {
  const { t } = useTranslation("admin");
  const busy = ["creating", "uploading", "validating"].includes(phase);
  if (!capabilities && !error) return <p className="admin-muted">{t("assets.checkingUploadSupport")}</p>;
  if (capabilities && !capabilities.directUpload) {
    return <p className="admin-muted">{t("productEdit.directUploadUnavailableGeneric")}</p>;
  }
  return (
    <div className="admin-inline-upload">
      <div className="admin-inline-upload-grid">
        <label>
          <span>{t("productEdit.uploadModelFileLabel")}</span>
          <input type="file" accept=".glb,.gltf" disabled={busy} onChange={(event) => onFile(event.target.files?.[0] ?? null)} />
        </label>
        <div className="admin-upload-status">
          <span className="admin-muted">{file ? file.name : t("productEdit.noFileSelected")}</span>
          <button type="button" disabled={busy || !file || Boolean(validationError) || ["invalid", "failed"].includes(phase)} onClick={onUpload}>
            {busy ? t("productEdit.uploading") : t("productEdit.uploadAndSelect")}
          </button>
          {phase === "uploading" && <button type="button" onClick={onCancel}>{t("actions.cancel", { ns: "common" })}</button>}
          {["invalid", "failed"].includes(phase) && <p className="admin-muted">{t("productEdit.pickDifferentFile")}</p>}
        </div>
      </div>
      {selectedKey && <p className="admin-muted">{t("productEdit.willUploadTo")} <code>{selectedKey}</code></p>}
      {busy && <div className="admin-upload-progress"><progress max="100" value={progress} /><span>{phase}: {progress}%</span></div>}
      {phase === "ready" && <p className="admin-success">{t("productEdit.modelUploadedSelected")}</p>}
      {phase === "invalid" && <p className="admin-error" role="alert">{t("productEdit.modelUploadInvalid")}</p>}
      {phase === "cancelled" && <p className="admin-muted">{t("assets.uploadCancelled")}</p>}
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

function validateModelUpload(t, file, key, capabilities) {
  if (!file) return null;
  if (!key) return t("productEdit.enterIdBeforeUpload");
  if (!isSafeRelativeKey(key)) return t("productEdit.modelKeyMustBeSafe");
  const extension = getExtension(key);
  if (![".glb", ".gltf"].includes(extension)) return t("productEdit.modelFileMustBeGlb");
  if (getExtension(file.name) !== extension) return t("productEdit.extensionMismatch");
  if (capabilities?.maxBytesByKind?.MODEL && file.size > capabilities.maxBytesByKind.MODEL) {
    return t("productEdit.modelFileTooLarge");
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
