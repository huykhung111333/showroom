import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Filter,
  Pencil,
  Plus,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  AdminError,
  ConfirmDialog,
  FormSkeleton,
  Pagination,
  StatusBadge,
  useBodyScrollLock,
  useListControls,
  usePagination,
  useToast,
} from "./AdminCommon";
import { Tooltip } from "../components/ui/Tooltip";
import {
  createEnvironment,
  loadAdminAssets,
  loadAdminEnvironment,
  loadAdminEnvironments,
  updateEnvironment,
} from "./adminApi";

const emptyForm = {
  id: "",
  name: "",
  status: "PUBLIC",
  hdrUrl: "",
  hdrAssetId: "",
  ambientIntensity: 0.8,
  directionalIntensity: 1.2,
  environmentIntensity: 1,
  backgroundBlurriness: 0.35,
  isDefault: false,
};

const ENVIRONMENT_FILTER_OPTIONS = {
  status: [
    { value: "ALL", label: "Status" },
    { value: "PUBLIC", label: "Public" },
    { value: "DRAFT", label: "Draft" },
    { value: "ARCHIVED", label: "Archived" },
  ],
  hdrState: [
    { value: "ALL", label: "HDR state" },
    { value: "READY", label: "Ready" },
    { value: "WARNING", label: "Warning" },
    { value: "UNLINKED", label: "Unlinked" },
  ],
  defaultState: [
    { value: "ALL", label: "Default" },
    { value: "DEFAULT", label: "Default" },
    { value: "NON_DEFAULT", label: "Non-default" },
  ],
};

const ENVIRONMENT_LIST_OPTIONS = {
  searchFields: ["_searchName", "_searchId", "_searchHdr"],
  initialFilters: {
    status: "ALL",
    hdrState: "ALL",
    defaultState: "ALL",
  },
  initialSort: { key: "name", direction: "asc" },
  filterDefs: {
    name: {
      sortValue(item) {
        return item.name ?? item.id ?? "";
      },
    },
    status: {
      filter(item, value) {
        return item.status === value;
      },
      sortValue(item) {
        return item.status ?? "";
      },
    },
    hdrState: {
      filter(item, value) {
        if (value === "READY") return item._hdrState === "READY";
        if (value === "WARNING") return item._hdrState === "WARNING";
        if (value === "UNLINKED") return item._hdrState === "UNLINKED";
        return true;
      },
      sortValue(item) {
        return item._hdrState ?? "";
      },
    },
    defaultState: {
      filter(item, value) {
        return value === "DEFAULT" ? Boolean(item.isDefault) : !item.isDefault;
      },
      sortValue(item) {
        return item.isDefault ? 0 : 1;
      },
    },
    lighting: {
      sortValue(item) {
        return Number(item.environmentIntensity ?? 0);
      },
    },
  },
};

export function EnvironmentListPage({ adminApiKey, onNavigate, search }) {
  const [state, setState] = useState({ items: [], loading: true, error: null });
  const [assets, setAssets] = useState([]);
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [archivingId, setArchivingId] = useState(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [createState, setCreateState] = useState({ saving: false, error: null });
  const [editor, setEditor] = useState({
    open: false,
    environmentId: null,
    loading: false,
    saving: false,
    error: null,
    originalIsDefault: false,
    form: emptyForm,
    environment: null,
  });
  const toast = useToast();
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);
  const editEnvironmentId = searchParams.get("edit");

  const refreshEnvironments = useCallback(async (signal) => {
    const items = await loadAdminEnvironments(adminApiKey, { signal });
    setState({ items: items.map(withEnvironmentDisplayState), loading: false, error: null });
  }, [adminApiKey]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      refreshEnvironments(controller.signal),
      loadAdminAssets(adminApiKey, { kind: "HDR", signal: controller.signal }),
    ])
      .then(([, loadedAssets]) => {
        setAssets(loadedAssets.filter(isReadyHdrAsset));
      })
      .catch((error) => {
        if (error.name !== "AbortError") {
          setState({ items: [], loading: false, error });
          setAssets([]);
        }
      });
    return () => controller.abort();
  }, [adminApiKey, refreshEnvironments]);

  useEffect(() => {
    if (!editEnvironmentId) {
      setEditor((current) =>
        current.open || current.environmentId
          ? {
              open: false,
              environmentId: null,
              loading: false,
              saving: false,
              error: null,
              originalIsDefault: false,
              form: emptyForm,
              environment: null,
            }
          : current,
      );
      return undefined;
    }

    const controller = new AbortController();
    setEditor({
      open: true,
      environmentId: editEnvironmentId,
      loading: true,
      saving: false,
      error: null,
      originalIsDefault: false,
      form: emptyForm,
      environment: null,
    });
    loadAdminEnvironment(editEnvironmentId, adminApiKey, { signal: controller.signal })
      .then((environment) => {
        setEditor({
          open: true,
          environmentId: environment.id,
          loading: false,
          saving: false,
          error: null,
          originalIsDefault: Boolean(environment.isDefault),
          form: formFromEnvironment(environment),
          environment,
        });
      })
      .catch((error) => {
        if (error.name !== "AbortError") {
          setEditor({
            open: true,
            environmentId: editEnvironmentId,
            loading: false,
            saving: false,
            error,
            originalIsDefault: false,
            form: emptyForm,
            environment: null,
          });
        }
      });
    return () => controller.abort();
  }, [adminApiKey, editEnvironmentId]);

  const {
    query,
    setQuery,
    filters,
    setFilters,
    updateFilter,
    sort,
    toggleSort,
    filtered,
  } = useListControls(state.items, ENVIRONMENT_LIST_OPTIONS);
  const { page, pageCount, pageItems, goTo } = usePagination(filtered, 20);
  const activeFilterCount = Object.values(filters).filter((value) => value !== "ALL" && value !== "").length;

  useEffect(() => {
    goTo(0);
  }, [query, filters, sort, goTo]);

  const selectedAsset = resolveSelectedHdrAsset(editor.form, assets);

  function openEditor(environmentId) {
    const next = new URLSearchParams(searchParams);
    next.set("edit", environmentId);
    onNavigate(`/admin/environments?${next.toString()}`);
  }

  function closeEditor() {
    const next = new URLSearchParams(searchParams);
    next.delete("edit");
    const queryString = next.toString();
    onNavigate(queryString ? `/admin/environments?${queryString}` : "/admin/environments");
  }

  async function confirmArchive() {
    if (!archiveTarget || archivingId) return;
    setArchivingId(archiveTarget.id);
    try {
      await updateEnvironment(archiveTarget.id, { status: "ARCHIVED" }, adminApiKey);
      await refreshEnvironments();
      toast?.(`Archived "${archiveTarget.name}".`);
      setArchiveTarget(null);
    } catch (error) {
      setState((current) => ({ ...current, error }));
    } finally {
      setArchivingId(null);
    }
  }

  function update(field, value) {
    setEditor((current) => ({
      ...current,
      form: {
        ...current.form,
        [field]: value,
        ...(field === "isDefault" && value ? { status: "PUBLIC" } : {}),
      },
    }));
  }

  async function handleCreate({ id, name, hdrUrl }) {
    setCreateState({ saving: true, error: null });
    try {
      await createEnvironment({ id, name, hdrUrl }, adminApiKey);
      await refreshEnvironments();
      setShowCreateDialog(false);
      setCreateState({ saving: false, error: null });
      toast?.("Environment created.");
    } catch (error) {
      setCreateState({ saving: false, error });
    }
  }

  async function save(event) {
    event.preventDefault();
    if (!editor.environmentId) return;

    setEditor((current) => ({ ...current, saving: true, error: null }));
    try {
      await updateEnvironment(
        editor.environmentId,
        {
          name: editor.form.name.trim(),
          status: editor.form.isDefault ? "PUBLIC" : editor.form.status,
          hdrUrl: editor.form.hdrUrl.trim(),
          ambientIntensity: Number(editor.form.ambientIntensity),
          directionalIntensity: Number(editor.form.directionalIntensity),
          environmentIntensity: Number(editor.form.environmentIntensity),
          backgroundBlurriness: Number(editor.form.backgroundBlurriness),
          isDefault: editor.form.isDefault,
        },
        adminApiKey,
      );

      await refreshEnvironments();
      setEditor((current) => ({ ...current, saving: false }));
      toast?.("Environment saved.");
      closeEditor();
    } catch (error) {
      setEditor((current) => ({ ...current, saving: false, error }));
    }
  }

  return (
    <section className="admin-card admin-assets-card admin-environments-card">
      {archiveTarget && (
        <ConfirmDialog
          title="Archive Environment"
          description={`Archive "${archiveTarget.name}"? It will stay in the catalog but no longer appear in environment pickers.`}
          confirmLabel={archivingId === archiveTarget.id ? "Archiving..." : "Archive"}
          confirmVariant="danger"
          onConfirm={confirmArchive}
          onCancel={() => (archivingId ? null : setArchiveTarget(null))}
        />
      )}
      <EnvironmentEditorModal
        open={editor.open}
        state={editor}
        assets={assets}
        selectedAsset={selectedAsset}
        onClose={closeEditor}
        onSave={save}
        onUpdate={update}
      />

      {showCreateDialog && (
        <CreateEnvironmentDialog
          assets={assets}
          saving={createState.saving}
          error={createState.error}
          onConfirm={handleCreate}
          onCancel={() => { setShowCreateDialog(false); setCreateState({ saving: false, error: null }); }}
        />
      )}

      {searchParams.get("message") && <p className="admin-success">{searchParams.get("message")}</p>}
      {state.loading && <p className="admin-muted">Loading environments...</p>}
      {state.error && <AdminError error={state.error} />}

      {!state.loading && !state.error && (
        <>
          <div className="admin-assets-topbar">
            <label className="admin-assets-toolbar__search">
              <span className="admin-assets-searchbox">
                <Search size={15} />
                <input
                  className="admin-list-search admin-assets-toolbar__search-input"
                  type="search"
                  placeholder="Search by name, ID, or HDR key..."
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </span>
            </label>
            <div className="admin-assets-toolbar__summary" aria-label="Search results summary">
              <span>{filtered.length} result{filtered.length === 1 ? "" : "s"}</span>
              <span>{state.items.length} total</span>
            </div>
            <div className="admin-assets-actions">
              <button
                type="button"
                className="admin-assets-button admin-assets-button--primary"
                onClick={() => setShowCreateDialog(true)}
              >
                <Plus size={14} />
                <span className="admin-assets-button__label">New Environment</span>
              </button>
            </div>
          </div>

          <div className="admin-assets-filters" aria-label="Environment filters">
            <div className="admin-assets-filters__header">
              <span><Filter size={14} /> Filters</span>
              <strong>{activeFilterCount} active</strong>
              <button
                type="button"
                className="admin-assets-filters__clear"
                disabled={activeFilterCount === 0}
                onClick={() => setFilters(ENVIRONMENT_LIST_OPTIONS.initialFilters)}
              >
                Clear
              </button>
            </div>
            <div className="admin-assets-filters__grid">
              <FilterSelect label="Status" value={filters.status} options={ENVIRONMENT_FILTER_OPTIONS.status} onChange={(value) => updateFilter("status", value)} />
              <FilterSelect label="HDR state" value={filters.hdrState} options={ENVIRONMENT_FILTER_OPTIONS.hdrState} onChange={(value) => updateFilter("hdrState", value)} />
              <FilterSelect label="Default" value={filters.defaultState} options={ENVIRONMENT_FILTER_OPTIONS.defaultState} onChange={(value) => updateFilter("defaultState", value)} />
            </div>
          </div>

          {state.items.length === 0 && <p className="admin-muted">No environments configured.</p>}
          {state.items.length > 0 && filtered.length === 0 && <p className="admin-muted">No environments match filters.</p>}
          {filtered.length > 0 && (
            <div className="admin-table-wrapper">
              <table className="admin-table admin-assets-table admin-environments-table">
                <thead>
                  <tr>
                    <th>Preview</th>
                    <SortableHeader label="Environment" column="name" sort={sort} onToggle={toggleSort} />
                    <th>HDR source</th>
                    <SortableHeader label="Status" column="status" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label="Lighting" column="lighting" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label="HDR state" column="hdrState" sort={sort} onToggle={toggleSort} />
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((environment) => (
                    <tr key={environment.id} className="admin-assets-row">
                      <td className="admin-assets-image-cell">
                        <EnvironmentPreview environment={environment} />
                      </td>
                      <td className="admin-assets-name-cell">
                        <div className="admin-assets-name-block">
                          <strong>{environment.name}</strong>
                          <small>{environment.id}</small>
                        </div>
                      </td>
                      <td className="admin-environments-source-cell">
                        <code>{environment.hdrAsset?.key ?? environment.hdrUrl}</code>
                        {environment.hdrPublicUrl && <small>{environment.hdrPublicUrl}</small>}
                      </td>
                      <td>
                        <div className="admin-assets-type-stack">
                          <StatusBadge status={environment.status ?? "PUBLIC"} />
                          {environment.isDefault && <span className="admin-badge badge--ready">Default</span>}
                        </div>
                      </td>
                      <td>
                        <div className="admin-environments-lighting">
                          {formatLightingSummary(environment).map((item) => (
                            <span key={item.label} className="admin-assets-data-pill">
                              {item.label}: {item.value}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <EnvironmentWarningState environment={environment} />
                      </td>
                      <td className="admin-row-actions admin-row-actions--icon">
                        <button
                          type="button"
                          className="admin-assets-button admin-assets-button--ghost admin-assets-button--icon"
                          aria-label="Edit environment"
                          title="Edit environment"
                          onClick={() => openEditor(environment.id)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="admin-assets-button admin-assets-button--danger admin-assets-button--icon"
                          aria-label={archiveButtonLabel(environment, archivingId)}
                          title={archiveButtonLabel(environment, archivingId)}
                          disabled={environment.isDefault || environment.status === "ARCHIVED" || archivingId === environment.id}
                          onClick={() => setArchiveTarget(environment)}
                        >
                          <Archive size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={page} pageCount={pageCount} total={filtered.length} pageSize={20} goTo={goTo} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

function EnvironmentEditorModal({ open, state, assets, selectedAsset, onClose, onSave, onUpdate }) {
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  useBodyScrollLock(open);

  const isDirty = Boolean(state.environment) &&
    JSON.stringify(state.form) !== JSON.stringify(formFromEnvironment(state.environment));

  function requestClose() {
    if (isDirty) setShowDiscardConfirm(true);
    else onClose();
  }

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isDirty]);

  if (!open) return null;

  function handleBackdropPointerDown(event) {
    if (event.target === event.currentTarget) requestClose();
  }

  const warnings = getEnvironmentWarnings(state.environment);
  const canSave = state.form.name.trim() && state.form.hdrUrl.trim() && !state.saving;

  return (
    <>
    {showDiscardConfirm && (
      <ConfirmDialog
        title="Discard unsaved changes?"
        description="Your changes to this environment will be lost."
        confirmLabel="Discard"
        confirmVariant="danger"
        onConfirm={() => { setShowDiscardConfirm(false); onClose(); }}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    )}
    <div
      className="admin-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Environment"
      onMouseDown={handleBackdropPointerDown}
    >
      <div className="admin-dialog admin-dialog--wide admin-asset-dialog admin-environment-dialog">
        <div className="admin-dialog-inner admin-dialog-inner--modal">
          <div className="admin-dialog-header admin-asset-dialog__header">
            <div>
              <h3 className="admin-dialog-title">Edit Environment</h3>
              <p className="admin-dialog-desc">Link a READY HDR asset and tune runtime lighting.</p>
            </div>
            <div className="admin-asset-dialog__header-actions">
              {!state.loading && <StatusBadge status={state.form.isDefault ? "PUBLIC" : state.form.status} />}
              {state.form.isDefault && <span className="admin-badge badge--ready">Default</span>}
              <button type="button" className="admin-dialog-close admin-dialog-close--bare" aria-label="Close" onClick={requestClose}>
                <X size={16} />
              </button>
            </div>
          </div>

          {state.loading && <FormSkeleton rows={6} />}
          {!state.loading && (
            <form className="admin-form admin-environment-modal-form" onSubmit={onSave}>
              {state.error && <AdminError error={state.error} />}
              <div className="admin-environment-modal-scroll">
                <section className="admin-fieldset admin-environment-panel">
                  <div className="admin-environment-grid admin-environment-grid--summary">
                    <FieldBlock label="Name">
                      <input aria-label="Name" value={state.form.name} onChange={(event) => onUpdate("name", event.target.value)} />
                    </FieldBlock>
                    <FieldBlock className="admin-readonly-field" label="Environment ID">
                      <input aria-label="Environment ID" value={state.form.id} disabled readOnly />
                    </FieldBlock>
                  </div>

                  <div className="admin-environment-grid admin-environment-grid--asset">
                    <FieldBlock label="HDR source asset">
                      <select
                        aria-label="HDR source asset"
                        value={selectedAsset?.id ?? ""}
                        onChange={(event) => {
                          const asset = assets.find((item) => item.id === event.target.value);
                          onUpdate("hdrAssetId", asset?.id ?? "");
                          onUpdate("hdrUrl", asset?.key ?? state.form.hdrUrl);
                        }}
                      >
                        <option value="">Select HDR asset...</option>
                        {assets.map((asset) => (
                          <option key={asset.id} value={asset.id}>{asset.key}</option>
                        ))}
                      </select>
                      {assets.length === 0 && (
                        <p className="admin-muted" style={{ marginTop: "0.35rem" }}>
                          No READY HDR assets available. Upload and validate an HDR asset in Assets first.
                        </p>
                      )}
                    </FieldBlock>
                    <FieldBlock className="admin-readonly-field" label="Resolved HDR key">
                      <input aria-label="Resolved HDR key" value={state.form.hdrUrl} disabled readOnly />
                    </FieldBlock>
                    <FieldBlock className="admin-asset-form-grid__full admin-readonly-field" label="Public URL">
                      <input aria-label="Public URL" value={state.environment?.hdrPublicUrl ?? ""} disabled readOnly placeholder="Available when the linked HDR asset is READY" />
                    </FieldBlock>
                  </div>

                  {warnings.length > 0 && (
                    <div className="admin-environment-warning" role="alert">
                      <TriangleAlert size={15} />
                      <span>{warnings.map(formatEnvironmentWarning).join(", ")}</span>
                    </div>
                  )}

                  <div className="admin-environment-grid admin-environment-grid--metrics">
                    <FieldBlock label="Ambient">
                      <NumberField label="Ambient" value={state.form.ambientIntensity} step={0.1} onChange={(value) => onUpdate("ambientIntensity", value)} />
                    </FieldBlock>
                    <FieldBlock label="Directional">
                      <NumberField label="Directional" value={state.form.directionalIntensity} step={0.1} onChange={(value) => onUpdate("directionalIntensity", value)} />
                    </FieldBlock>
                    <FieldBlock label="Environment">
                      <NumberField label="Environment" value={state.form.environmentIntensity} step={0.1} onChange={(value) => onUpdate("environmentIntensity", value)} />
                    </FieldBlock>
                    <FieldBlock label="Blur">
                      <NumberField label="Blur" value={state.form.backgroundBlurriness} step={0.05} min={0} onChange={(value) => onUpdate("backgroundBlurriness", value)} />
                    </FieldBlock>
                  </div>

                  <div className="admin-environment-grid admin-environment-grid--state">
                    <FieldBlock
                      label="Status"
                      meta={state.form.isDefault ? "Default environments stay public." : ""}
                      className={state.form.isDefault ? "admin-readonly-field" : ""}
                    >
                      <select
                        aria-label="Status"
                        value={state.form.isDefault ? "PUBLIC" : state.form.status}
                        disabled={state.form.isDefault}
                        onChange={(event) => onUpdate("status", event.target.value)}
                      >
                        <option value="DRAFT">Draft</option>
                        <option value="PUBLIC">Public</option>
                        <option value="ARCHIVED">Archived</option>
                      </select>
                    </FieldBlock>
                    <div className="admin-environment-toggle-row">
                      <FieldLabel text="Default" />
                      <label className="admin-checkbox admin-checkbox--panel">
                        <input
                          type="checkbox"
                          checked={state.form.isDefault}
                          disabled={state.originalIsDefault}
                          onChange={(event) => onUpdate("isDefault", event.target.checked)}
                        />
                        <span>Set as default environment</span>
                      </label>
                      <p className="admin-environment-toggle-meta">
                        Fallback when product or showroom config does not override it.
                      </p>
                      {state.originalIsDefault && (
                        <p className="admin-muted" style={{ marginTop: "0.25rem", fontSize: "0.75rem" }}>
                          To remove default status, set another environment as default first.
                        </p>
                      )}
                    </div>
                  </div>
                </section>

                <div className="admin-environment-source-note">
                  <strong>Current source</strong>
                  <EnvironmentPreview environment={state.environment ?? { hdrAsset: selectedAsset, hdrReady: Boolean(selectedAsset), warnings: [] }} large />
                  <span>{selectedAsset?.key ?? state.form.hdrUrl}</span>
                </div>
              </div>

              <div className="admin-form-actions admin-form-actions--modal-footer">
                <button type="submit" className="admin-assets-button admin-assets-button--primary" disabled={!canSave}>
                  <CheckCheck size={14} />
                  {state.saving ? "Saving..." : "Save changes"}
                </button>
                <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={requestClose}>
                  <X size={14} />
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
    </>
  );
}

function CreateEnvironmentDialog({ assets, saving, error, onConfirm, onCancel }) {
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [hdrAssetId, setHdrAssetId] = useState("");

  const selectedAsset = assets.find((a) => a.id === hdrAssetId) ?? null;
  const canSubmit = id.trim() && name.trim() && selectedAsset && !saving;

  function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    onConfirm({ id: id.trim(), name: name.trim(), hdrUrl: selectedAsset.key });
  }

  return (
    <div className="admin-modal-overlay" role="dialog" aria-modal="true" aria-label="New Environment" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="admin-dialog">
        <div className="admin-dialog-inner">
          <h3 className="admin-dialog-title">New Environment</h3>
          <p className="admin-dialog-desc">Create an environment that products and showrooms can reference for HDR lighting.</p>
          <form onSubmit={handleSubmit}>
            <div style={{ display: "grid", gap: "0.75rem", marginBottom: "0.75rem" }}>
              <label style={{ display: "grid", gap: "0.25rem" }}>
                <span style={{ fontSize: "0.8125rem", fontWeight: 600 }}>Environment ID <span style={{ color: "var(--adm-muted)", fontWeight: 400 }}>(unique slug, e.g. studio)</span></span>
                <input type="text" value={id} autoFocus placeholder="studio" onChange={(e) => setId(e.target.value)} />
              </label>
              <label style={{ display: "grid", gap: "0.25rem" }}>
                <span style={{ fontSize: "0.8125rem", fontWeight: 600 }}>Name</span>
                <input type="text" value={name} placeholder="Studio" onChange={(e) => setName(e.target.value)} />
              </label>
              <label style={{ display: "grid", gap: "0.25rem" }}>
                <span style={{ fontSize: "0.8125rem", fontWeight: 600 }}>HDR asset</span>
                {assets.length === 0 ? (
                  <p className="admin-muted">No READY HDR assets. Upload and validate one in Assets first.</p>
                ) : (
                  <select value={hdrAssetId} onChange={(e) => setHdrAssetId(e.target.value)}>
                    <option value="">Select READY HDR asset...</option>
                    {assets.map((a) => <option key={a.id} value={a.id}>{a.key}</option>)}
                  </select>
                )}
              </label>
            </div>
            {error && <AdminError error={error} />}
            <div className="admin-dialog-actions">
              <button type="button" onClick={onCancel} disabled={saving}>Cancel</button>
              <button type="submit" disabled={!canSubmit}>{saving ? "Creating..." : "Create Environment"}</button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

function FilterSelect({ label, value, options, onChange }) {
  return (
    <label className="admin-assets-filter-field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}

function SortableHeader({ label, column, sort, onToggle }) {
  const active = sort.key === column;
  const direction = active ? sort.direction : null;
  return (
    <th aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none"}>
      <button
        type="button"
        className={`admin-table-sort${active ? " admin-table-sort--active" : ""}`}
        aria-pressed={active}
        title={active ? `${label}: ${direction}` : `${label}: not sorted`}
        onClick={() => onToggle(column)}
      >
        <span className="admin-table-sort__label">{label}</span>
        <span className="admin-table-sort__state">
          {direction && <span className="admin-table-sort__direction">{direction === "asc" ? "A-Z" : "Z-A"}</span>}
          {direction === "desc" ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
        </span>
      </button>
    </th>
  );
}

function EnvironmentPreview({ environment, large = false }) {
  const url = environment?.hdrAsset?.previewImage?.publicUrl ?? null;
  const ready = environment?.hdrReady === true || Boolean(url);
  const tone = ready ? "ready" : getEnvironmentWarnings(environment).length > 0 ? "error" : "empty";
  return (
    <div className={`admin-assets-preview admin-assets-preview--${tone}${large ? " admin-assets-preview--large" : ""}`}>
      {url ? (
        <img className="admin-assets-image-thumb" src={url} alt="" loading="lazy" />
      ) : (
        <div className="admin-assets-preview__empty" role="status" aria-label={ready ? "HDR ready" : "No HDR preview"}>
          {tone === "error" ? <TriangleAlert size={16} /> : <Filter size={16} />}
          <span>{ready ? "HDR" : "No image"}</span>
        </div>
      )}
    </div>
  );
}

function EnvironmentWarningState({ environment }) {
  const warnings = getEnvironmentWarnings(environment);
  if (environment._hdrState === "READY") {
    return <span className="admin-assets-preview-badge admin-assets-preview-badge--ready">Ready</span>;
  }
  return (
    <span className="admin-assets-preview-badge admin-assets-preview-badge--error" title={warnings.map(formatEnvironmentWarning).join(", ")}>
      <TriangleAlert size={14} />
      {environment._hdrState === "UNLINKED" ? "Unlinked" : "Warning"}
    </span>
  );
}

function FieldLabel({ text, hint = null }) {
  return (
    <span className="admin-field-label">
      <span>{text}</span>
      {hint ? <HelpHint text={hint} /> : null}
    </span>
  );
}

function HelpHint({ text }) {
  return (
    <Tooltip content={text} side="top" sideOffset={8}>
      <span className="admin-field-help" aria-label={text} tabIndex={0}>
        <span className="admin-field-help-icon">
          <CircleHelp size={14} />
        </span>
      </span>
    </Tooltip>
  );
}

function FieldBlock({ label, hint = null, meta = "", className = "", children }) {
  return (
    <div className={`admin-field-block ${className}`.trim()}>
      <FieldLabel text={label} hint={hint} />
      <div className="admin-field-block-control">{children}</div>
      {meta ? <small>{meta}</small> : null}
    </div>
  );
}

function NumberField({ label, value, step, min = null, onChange }) {
  function nudge(direction) {
    const current = Number(value);
    const base = Number.isFinite(current) ? current : 0;
    const next = base + direction * step;
    const clamped = min == null ? next : Math.max(min, next);
    onChange(formatSteppedNumber(clamped, step));
  }

  return (
    <div className="admin-number-stepper">
      <input
        aria-label={label}
        type="number"
        step={step}
        min={min ?? undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <div className="admin-number-stepper-controls" aria-hidden="false">
        <button type="button" aria-label="Increase value" onClick={() => nudge(1)}>
          <ChevronUp size={13} />
        </button>
        <button type="button" aria-label="Decrease value" onClick={() => nudge(-1)}>
          <ChevronDown size={13} />
        </button>
      </div>
    </div>
  );
}

function formFromEnvironment(environment) {
  return {
    id: environment.id,
    name: environment.name,
    status: environment.status ?? "PUBLIC",
    hdrUrl: environment.hdrUrl,
    hdrAssetId: environment.hdrAssetId ?? "",
    ambientIntensity: environment.ambientIntensity ?? 0.8,
    directionalIntensity: environment.directionalIntensity ?? 1.2,
    environmentIntensity: environment.environmentIntensity ?? 1,
    backgroundBlurriness: environment.backgroundBlurriness ?? 0.35,
    isDefault: Boolean(environment.isDefault),
  };
}

function withEnvironmentDisplayState(environment) {
  const warnings = getEnvironmentWarnings(environment);
  const hdrState = environment.hdrReady ? "READY" : warnings.includes("HDR_ASSET_NOT_LINKED") ? "UNLINKED" : "WARNING";
  return {
    ...environment,
    _hdrState: hdrState,
    _searchName: environment.name,
    _searchId: environment.id,
    _searchHdr: environment.hdrAsset?.key ?? environment.hdrUrl ?? "",
  };
}

function isReadyHdrAsset(asset) {
  return asset?.kind === "HDR" && asset.status === "READY";
}

function resolveSelectedHdrAsset(form, assets) {
  return (
    assets.find((asset) => asset.id === form.hdrAssetId) ??
    assets.find((asset) => normalizeKey(asset.key) === normalizeKey(form.hdrUrl)) ??
    null
  );
}

function getEnvironmentWarnings(environment) {
  return environment?.warnings ?? [];
}

function formatEnvironmentWarning(warning) {
  const labels = {
    HDR_ASSET_NOT_LINKED: "HDR asset not linked",
    HDR_ASSET_MISSING: "HDR asset missing",
    HDR_ASSET_WRONG_KIND: "Linked asset is not HDR",
    HDR_ASSET_PENDING: "HDR asset pending",
    HDR_ASSET_INVALID: "HDR asset invalid",
    HDR_ASSET_MISSING_STATUS: "HDR asset missing",
    HDR_URL_ASSET_MISMATCH: "HDR key mismatch",
  };
  return labels[warning] ?? warning.replaceAll("_", " ").toLowerCase();
}

function formatLightingSummary(environment) {
  return [
    { label: "Amb", value: formatNumber(environment.ambientIntensity) },
    { label: "Dir", value: formatNumber(environment.directionalIntensity) },
    { label: "Env", value: formatNumber(environment.environmentIntensity) },
    { label: "Blur", value: formatNumber(environment.backgroundBlurriness) },
  ];
}

function archiveButtonLabel(environment, archivingId) {
  if (environment.isDefault) return "Default environment cannot be archived";
  if (environment.status === "ARCHIVED") return "Environment is already archived";
  if (archivingId === environment.id) return "Archiving environment";
  return "Archive environment";
}

function normalizeKey(value) {
  return String(value ?? "").replace(/^\/+/, "").trim();
}

function formatNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(2).replace(/\.?0+$/, "") : "-";
}

function formatSteppedNumber(value, step) {
  const decimals = String(step).split(".")[1]?.length ?? 0;
  return value.toFixed(decimals).replace(/\.?0+$/, "");
}
