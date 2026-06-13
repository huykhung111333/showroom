import { useEffect, useMemo, useState } from "react";
import { AdminError, ValidationSummary } from "./AdminCommon";
import {
  createProductWithConfig,
  deleteProduct,
  loadAdminAssets,
  loadAdminProductConfig,
  updateProductConfig,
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
  const [state, setState] = useState({ loading: mode === "edit", saving: false, deleting: false, error: null, success: null });
  const [assets, setAssets] = useState([]);
  const [validatingAssetId, setValidatingAssetId] = useState(null);
  const errors = useMemo(() => validateProductForm(form), [form]);
  const update = (patch) => setForm((current) => ({ ...current, ...patch }));

  useEffect(() => {
    if (mode !== "edit") return;
    const controller = new AbortController();
    loadAdminProductConfig(productId, adminApiKey, { signal: controller.signal })
      .then((config) => { setForm(mapProductConfigToForm(config)); setState((current) => ({ ...current, loading: false, error: null })); })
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

  async function inspectAsset(asset) {
    setValidatingAssetId(asset.id);
    try {
      const updated = await validateAsset(asset.id, adminApiKey);
      setAssets((current) => current.map((item) => item.id === updated.id ? updated : item));
      update({ modelAsset: updated });
      setState((current) => ({ ...current, success: "Model asset validation completed.", error: null }));
    } catch (error) { setState((current) => ({ ...current, error })); }
    finally { setValidatingAssetId(null); }
  }

  async function submit(event) {
    event.preventDefault();
    if (errors.length > 0) return;
    setState((current) => ({ ...current, saving: true, error: null, success: null }));
    try {
      const payload = buildProductPayload(form);
      const saved = mode === "create"
        ? await createProductWithConfig(payload, adminApiKey)
        : await updateProductConfig(productId, Object.fromEntries(Object.entries(payload).filter(([key]) => key !== "id")), adminApiKey);
      const refreshed = await loadAdminProductConfig(saved.id, adminApiKey);
      setForm(mapProductConfigToForm(refreshed));
      setState((current) => ({ ...current, saving: false, success: "Saved successfully." }));
      if (mode === "create") onNavigate(`/admin/products/${saved.id}/edit?message=Created successfully.`);
    } catch (error) {
      setState((current) => ({ ...current, saving: false, error }));
    }
  }

  async function remove() {
    if (!window.confirm(`Delete product "${productId}" and all nested metadata?`)) return;
    setState((current) => ({ ...current, deleting: true, error: null }));
    try { await deleteProduct(productId, adminApiKey); onNavigate("/admin/products?message=Product deleted."); }
    catch (error) { setState((current) => ({ ...current, deleting: false, error })); }
  }

  return (
    <section className="admin-card">
      <div className="admin-card-header"><div><h2>{mode === "create" ? "Create Product" : `Edit Product: ${productId}`}</h2><p>Structured mode is the source of truth. Advanced JSON is applied only after validation.</p></div>{form.id && <a href={`/showroom/${encodeURIComponent(form.id)}`} target="_blank" rel="noreferrer">Open showroom</a>}</div>
      {state.loading && <p className="admin-muted">Loading product metadata...</p>}
      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {state.error && <AdminError error={state.error} />}
      {state.success && <p className="admin-success">{state.success}</p>}
      {!state.loading && <form className="admin-form" noValidate onSubmit={submit}>
        <BasicProductFields assets={assets} form={form} mode={mode} onValidateAsset={inspectAsset} update={update} validating={Boolean(validatingAssetId)} />
        <ColorsEditor form={form} update={update} />
        <MaterialsEditor form={form} update={update} />
        <HotspotsEditor form={form} update={update} />
        <TourStepsEditor form={form} update={update} />
        <ValidationSummary errors={errors} />
        <div className="admin-form-actions"><button type="submit" disabled={state.saving || state.deleting || errors.length > 0}>{state.saving ? "Saving..." : mode === "create" ? "Create Product" : "Save Changes"}</button>{mode === "edit" && <button type="button" className="admin-danger-button" disabled={state.saving || state.deleting} onClick={remove}>{state.deleting ? "Deleting..." : "Delete Product"}</button>}</div>
      </form>}
    </section>
  );
}
