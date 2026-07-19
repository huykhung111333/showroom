import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Archive,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Filter,
  Globe2,
  Pencil,
  Plus,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import {
  AdminError,
  ConfirmDialog,
  EmptyState,
  FormSkeleton,
  Modal,
  Pagination,
  SortableHeader,
  StatusBadge,
  useToast,
} from "./AdminCommon";
import { ActionMenu } from "./primitives/ActionMenu.jsx";
import { DataTable } from "./primitives/DataTable.jsx";
import { buildListUrl, parseListParams } from "./adminListUrlParams.js";
import { Tooltip } from "../components/ui/Tooltip";
import {
  createEnvironment,
  loadAdminAssetsPage,
  loadAdminEnvironment,
  loadAdminEnvironments,
  updateEnvironment,
} from "./adminApi";
import { RemoteSearchSelect } from "./primitives/RemoteSearchSelect.jsx";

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

const ENVIRONMENT_FILTER_VALUES = {
  status: ["", "PUBLIC", "DRAFT", "ARCHIVED"],
  defaultState: ["", "DEFAULT", "NON_DEFAULT"],
};

function useEnvironmentFilterOptions() {
  const { t } = useTranslation("admin");
  return {
    status: ENVIRONMENT_FILTER_VALUES.status.map((value) => ({
      value,
      label: value === "" ? t("environments.filterStatusLabel") : t(`status.${value}`, { ns: "common" }),
    })),
    defaultState: ENVIRONMENT_FILTER_VALUES.defaultState.map((value) => ({
      value,
      label: value === "" ? t("environments.filterDefaultLabel") : value === "DEFAULT" ? t("environments.defaultOnly") : t("environments.nonDefault"),
    })),
  };
}

const ENVIRONMENT_PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

export function EnvironmentListPage({ adminApiKey, onNavigate, search }) {
  const { t } = useTranslation("admin");
  const filterOptions = useEnvironmentFilterOptions();
  const { status: statusFilter, q, sort, order, offset } = parseListParams(search);
  const searchParams = new URLSearchParams(search);
  const defaultStateFilter = searchParams.get("defaultState") ?? "";
  const editEnvironmentId = searchParams.get("edit");
  const [queryInput, setQueryInput] = useState(q);
  const [queryInputSyncedTo, setQueryInputSyncedTo] = useState(q);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loadedKey, setLoadedKey] = useState(null);
  const [error, setError] = useState(null);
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
  const loading = loadedKey !== search;

  if (q !== queryInputSyncedTo) {
    setQueryInputSyncedTo(q);
    setQueryInput(q);
  }

  useEffect(() => {
    if (queryInput === q) return undefined;
    const timer = setTimeout(() => {
      onNavigate(buildListUrl("/admin/environments", search, { q: queryInput }));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when the debounced value or the URL's own q changes
  }, [queryInput, q]);

  const refreshEnvironments = useCallback((options = {}) => loadAdminEnvironments(adminApiKey, options).then((res) => {
    setItems(res.data.map(withEnvironmentDisplayState));
    setTotal(res.total);
    setLoadedKey(search);
    setError(null);
  }).catch((err) => {
    if (err.name === "AbortError") return;
    setLoadedKey(search);
    setError(err);
  }), [adminApiKey, search]);

  useEffect(() => {
    const controller = new AbortController();
    refreshEnvironments({
      limit: ENVIRONMENT_PAGE_SIZE,
      offset,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(defaultStateFilter ? { isDefault: defaultStateFilter === "DEFAULT" } : {}),
      ...(q ? { q } : {}),
      ...(sort ? { sort, order } : {}),
      signal: controller.signal,
    });
    return () => controller.abort();
  }, [adminApiKey, refreshEnvironments, offset, statusFilter, defaultStateFilter, q, sort, order]);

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

  // The environment's own linked asset (from its GET response), independent
  // of whatever the HDR picker's search box currently shows — so the "current
  // source" preview and the picker's initial value never depend on the
  // picker's live search results including this exact asset.
  const selectedAsset = editor.environment?.hdrAsset ?? null;
  const activeFilterCount = [statusFilter, defaultStateFilter].filter(Boolean).length;
  const sortState = { key: sort || null, direction: order };

  function updateFilter(key, value) {
    onNavigate(buildListUrl("/admin/environments", search, { [key]: value }));
  }

  function clearFilters() {
    onNavigate("/admin/environments");
  }

  function toggleSort(column) {
    const next = sort !== column ? "asc" : order === "asc" ? "desc" : null;
    onNavigate(buildListUrl("/admin/environments", search, next ? { sort: column, order: next } : { sort: "", order: "" }));
  }

  function paginate(newOffset) {
    onNavigate(buildListUrl("/admin/environments", search, { offset: newOffset > 0 ? String(newOffset) : "" }));
  }

  function reload() {
    return refreshEnvironments({
      limit: ENVIRONMENT_PAGE_SIZE,
      offset,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(defaultStateFilter ? { isDefault: defaultStateFilter === "DEFAULT" } : {}),
      ...(q ? { q } : {}),
      ...(sort ? { sort, order } : {}),
    });
  }

  function openEditor(environmentId) {
    onNavigate(buildListUrl("/admin/environments", search, { edit: environmentId }));
  }

  function closeEditor() {
    onNavigate(buildListUrl("/admin/environments", search, { edit: "" }));
  }

  async function confirmArchive() {
    if (!archiveTarget || archivingId) return;
    setArchivingId(archiveTarget.id);
    try {
      await updateEnvironment(archiveTarget.id, { status: "ARCHIVED" }, adminApiKey);
      await reload();
      toast?.(t("environments.toastArchived", { name: archiveTarget.name }));
      setArchiveTarget(null);
    } catch (error) {
      setError(error);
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
      await reload();
      setShowCreateDialog(false);
      setCreateState({ saving: false, error: null });
      toast?.(t("environments.toastCreated"));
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

      await reload();
      setEditor((current) => ({ ...current, saving: false }));
      toast?.(t("environments.toastSaved"));
      closeEditor();
    } catch (error) {
      setEditor((current) => ({ ...current, saving: false, error }));
    }
  }

  return (
    <section className="admin-list-page">
      {archiveTarget && (
        <ConfirmDialog
          title={t("environments.archiveDialogTitle")}
          description={t("environments.archiveDialogDesc", { name: archiveTarget.name })}
          confirmLabel={archivingId === archiveTarget.id ? t("environments.archiving") : t("environments.archiveConfirm")}
          confirmVariant="danger"
          onConfirm={confirmArchive}
          onCancel={() => (archivingId ? null : setArchiveTarget(null))}
        />
      )}
      <EnvironmentEditorModal
        open={editor.open}
        state={editor}
        adminApiKey={adminApiKey}
        selectedAsset={selectedAsset}
        onClose={closeEditor}
        onSave={save}
        onUpdate={update}
      />

      {showCreateDialog && (
        <CreateEnvironmentDialog
          adminApiKey={adminApiKey}
          saving={createState.saving}
          error={createState.error}
          onConfirm={handleCreate}
          onCancel={() => { setShowCreateDialog(false); setCreateState({ saving: false, error: null }); }}
        />
      )}

      {searchParams.get("message") && <p className="admin-success">{searchParams.get("message")}</p>}
      {loading && <p className="admin-muted">{t("environments.loading")}</p>}
      {!loading && error && <AdminError error={error} />}

      {!loading && !error && (
        <>
          <div className="admin-assets-topbar">
            <label className="admin-assets-toolbar__search">
              <span className="admin-assets-searchbox">
                <Search size={15} />
                <input
                  className="admin-list-search admin-assets-toolbar__search-input"
                  type="search"
                  placeholder={t("environments.searchPlaceholder")}
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                />
              </span>
            </label>
            <FilterSelect
              label={t("environments.filterStatusLabel")}
              value={statusFilter}
              options={filterOptions.status}
              onChange={(value) => updateFilter("status", value)}
              className="admin-assets-toolbar__status"
            />
            <div className="admin-assets-toolbar__summary" aria-label={t("environments.searchResultsSummaryAriaLabel")}>
              <span>{t("pagination.rangeOfTotal", { ns: "common", start: total === 0 ? 0 : offset + 1, end: Math.min(offset + items.length, total), total })}</span>
            </div>
            <div className="admin-assets-actions">
              <button
                type="button"
                className="admin-assets-button admin-assets-button--primary"
                aria-label={t("environments.newEnvironment")}
                title={t("environments.newEnvironment")}
                onClick={() => setShowCreateDialog(true)}
              >
                <Plus size={14} />
                <span className="admin-assets-button__label">{t("environments.newEnvironment")}</span>
              </button>
            </div>
          </div>

          <div className="admin-assets-filters" aria-label={t("environments.filtersAriaLabel")}>
            <div className="admin-assets-filters__header">
              <span><Filter size={14} /> {t("products.filtersHeading")}</span>
              <strong>{t("products.activeFiltersCount", { count: activeFilterCount })}</strong>
              <button
                type="button"
                className="admin-assets-filters__clear"
                disabled={activeFilterCount === 0}
                onClick={clearFilters}
              >
                {t("products.clearFilters")}
              </button>
            </div>
            <div className="admin-assets-filters__grid">
              <FilterSelect label={t("environments.filterDefaultLabel")} value={defaultStateFilter} options={filterOptions.defaultState} onChange={(value) => updateFilter("defaultState", value)} />
            </div>
          </div>

          {items.length === 0 && total === 0 && (
            <EmptyState
              icon={Globe2}
              title={t("environments.emptyNoEnvironments")}
              action={
                <button type="button" className="admin-assets-button admin-assets-button--primary" onClick={() => setShowCreateDialog(true)}>
                  <Plus size={14} />
                  {t("environments.newEnvironment")}
                </button>
              }
            />
          )}
          {items.length > 0 && (
            <DataTable tableClassName="admin-assets-table admin-environments-table">
              <thead>
                <tr>
                  <th>{t("environments.colPreview")}</th>
                  <SortableHeader label={t("environments.colEnvironment")} column="name" sort={sortState} onToggle={toggleSort} />
                  <th>{t("environments.colHdrSource")}</th>
                  <SortableHeader label={t("products.statusLabel")} column="status" sort={sortState} onToggle={toggleSort} />
                  <SortableHeader label={t("environments.colLighting")} column="environmentIntensity" sort={sortState} onToggle={toggleSort} />
                  <th>{t("environments.colHdrState")}</th>
                  <th aria-label={t("actions.actionsColumnLabel", { ns: "common" })} />
                </tr>
              </thead>
              <tbody>
                {items.map((environment) => (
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
                        {environment.isDefault && <span className="admin-badge badge--ready">{t("environments.defaultBadge")}</span>}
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
                    <td className="admin-row-actions--icon">
                      <div className="admin-row-actions admin-row-actions--icon">
                      <button
                        type="button"
                        className="admin-assets-button admin-assets-button--primary admin-assets-button--icon"
                        aria-label={t("environments.editEnvironment")}
                        title={t("environments.editEnvironment")}
                        onClick={() => openEditor(environment.id)}
                      >
                        <Pencil size={14} />
                      </button>
                      <ActionMenu
                        items={[
                          {
                            key: "archive",
                            label: archiveButtonLabel(t, environment, archivingId),
                            icon: Archive,
                            danger: true,
                            disabled: environment.isDefault || environment.status === "ARCHIVED" || archivingId === environment.id,
                            onSelect: () => setArchiveTarget(environment),
                          },
                        ]}
                      />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
          {items.length > 0 && (
            <Pagination
              page={Math.floor(offset / ENVIRONMENT_PAGE_SIZE)}
              pageCount={Math.max(1, Math.ceil(total / ENVIRONMENT_PAGE_SIZE))}
              total={total}
              pageSize={ENVIRONMENT_PAGE_SIZE}
              goTo={(nextPage) => paginate(nextPage * ENVIRONMENT_PAGE_SIZE)}
            />
          )}
        </>
      )}
    </section>
  );
}

function EnvironmentEditorModal({ open, state, adminApiKey, selectedAsset, onClose, onSave, onUpdate }) {
  const { t } = useTranslation("admin");
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const fetchHdrOptions = useCallback((query) => fetchHdrAssetOptions(adminApiKey, query), [adminApiKey]);

  const isDirty = Boolean(state.environment) &&
    JSON.stringify(state.form) !== JSON.stringify(formFromEnvironment(state.environment));

  function requestClose() {
    if (isDirty) setShowDiscardConfirm(true);
    else onClose();
  }

  if (!open) return null;

  const warnings = getEnvironmentWarnings(state.environment);
  const canSave = state.form.name.trim() && state.form.hdrUrl.trim() && !state.saving;

  return (
    <>
    {showDiscardConfirm && (
      <ConfirmDialog
        title={t("environments.discardDialogTitle")}
        description={t("environments.discardDialogDesc")}
        confirmLabel={t("environments.discardConfirm")}
        confirmVariant="danger"
        onConfirm={() => { setShowDiscardConfirm(false); onClose(); }}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    )}
    <Modal
      layout="raw"
      size="wide"
      title={t("environments.editEnvironmentDialogTitle")}
      onClose={requestClose}
      className="admin-asset-dialog admin-environment-dialog"
    >
        <div className="admin-dialog-inner admin-dialog-inner--modal">
          <div className="admin-dialog-header admin-asset-dialog__header">
            <div>
              <h3 className="admin-dialog-title">{t("environments.editEnvironmentDialogTitle")}</h3>
              <p className="admin-dialog-desc">{t("environments.editEnvironmentTagline")}</p>
            </div>
            <div className="admin-asset-dialog__header-actions">
              {!state.loading && <StatusBadge status={state.form.isDefault ? "PUBLIC" : state.form.status} />}
              {state.form.isDefault && <span className="admin-badge badge--ready">{t("environments.defaultBadge")}</span>}
              <button type="button" className="admin-dialog-close admin-dialog-close--bare" aria-label={t("actions.close", { ns: "common" })} onClick={requestClose}>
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
                    <FieldBlock label={t("environments.nameLabel")}>
                      <input aria-label={t("environments.nameLabel")} value={state.form.name} onChange={(event) => onUpdate("name", event.target.value)} />
                    </FieldBlock>
                    <FieldBlock className="admin-readonly-field" label={t("environments.environmentIdLabel")}>
                      <input aria-label={t("environments.environmentIdLabel")} value={state.form.id} disabled readOnly />
                    </FieldBlock>
                  </div>

                  <div className="admin-environment-grid admin-environment-grid--asset">
                    <FieldBlock label={t("environments.hdrSourceAssetLabel")}>
                      <RemoteSearchSelect
                        value={selectedAsset?.id ?? ""}
                        onChange={(_value, option) => {
                          onUpdate("hdrAssetId", option?.value ?? "");
                          onUpdate("hdrUrl", option?.label ?? state.form.hdrUrl);
                        }}
                        fetchOptions={fetchHdrOptions}
                        selectedOption={selectedAsset ? { value: selectedAsset.id, label: selectedAsset.key } : null}
                        emptyOptionLabel={t("environments.selectHdrAsset")}
                        searchLabel={t("environments.hdrSearchLabel")}
                        selectLabel={t("environments.hdrSourceAssetLabel")}
                        helpText={(shown, total) => t("environments.hdrSearchHint", { shown, total })}
                      />
                    </FieldBlock>
                    <FieldBlock className="admin-readonly-field" label={t("environments.resolvedHdrKeyLabel")}>
                      <input aria-label={t("environments.resolvedHdrKeyLabel")} value={state.form.hdrUrl} disabled readOnly />
                    </FieldBlock>
                    <FieldBlock className="admin-asset-form-grid__full admin-readonly-field" label={t("assets.publicUrlLabel")}>
                      <input aria-label={t("assets.publicUrlLabel")} value={state.environment?.hdrPublicUrl ?? ""} disabled readOnly placeholder={t("environments.publicUrlPlaceholder")} />
                    </FieldBlock>
                  </div>

                  {warnings.length > 0 && (
                    <div className="admin-environment-warning" role="alert">
                      <TriangleAlert size={15} />
                      <span>{warnings.map((warning) => formatEnvironmentWarning(t, warning)).join(", ")}</span>
                    </div>
                  )}

                  <div className="admin-environment-grid admin-environment-grid--metrics">
                    <FieldBlock label={t("environments.ambientLabel")}>
                      <NumberField label={t("environments.ambientLabel")} value={state.form.ambientIntensity} step={0.1} onChange={(value) => onUpdate("ambientIntensity", value)} />
                    </FieldBlock>
                    <FieldBlock label={t("environments.directionalLabel")}>
                      <NumberField label={t("environments.directionalLabel")} value={state.form.directionalIntensity} step={0.1} onChange={(value) => onUpdate("directionalIntensity", value)} />
                    </FieldBlock>
                    <FieldBlock label={t("environments.environmentIntensityLabel")}>
                      <NumberField label={t("environments.environmentIntensityLabel")} value={state.form.environmentIntensity} step={0.1} onChange={(value) => onUpdate("environmentIntensity", value)} />
                    </FieldBlock>
                    <FieldBlock label={t("environments.blurLabel")}>
                      <NumberField label={t("environments.blurLabel")} value={state.form.backgroundBlurriness} step={0.05} min={0} onChange={(value) => onUpdate("backgroundBlurriness", value)} />
                    </FieldBlock>
                  </div>

                  <div className="admin-environment-grid admin-environment-grid--state">
                    <FieldBlock
                      label={t("products.statusLabel")}
                      meta={state.form.isDefault ? t("environments.defaultStaysPublicHint") : ""}
                      className={state.form.isDefault ? "admin-readonly-field" : ""}
                    >
                      <select
                        aria-label={t("products.statusLabel")}
                        value={state.form.isDefault ? "PUBLIC" : state.form.status}
                        disabled={state.form.isDefault}
                        onChange={(event) => onUpdate("status", event.target.value)}
                      >
                        <option value="DRAFT">{t("status.DRAFT", { ns: "common" })}</option>
                        <option value="PUBLIC">{t("status.PUBLIC", { ns: "common" })}</option>
                        <option value="ARCHIVED">{t("status.ARCHIVED", { ns: "common" })}</option>
                      </select>
                    </FieldBlock>
                    <div className="admin-environment-toggle-row">
                      <FieldLabel text={t("environments.filterDefaultLabel")} />
                      <label className="admin-checkbox admin-checkbox--panel">
                        <input
                          type="checkbox"
                          checked={state.form.isDefault}
                          disabled={state.originalIsDefault}
                          onChange={(event) => onUpdate("isDefault", event.target.checked)}
                        />
                        <span>{t("environments.setAsDefaultLabel")}</span>
                      </label>
                      <p className="admin-environment-toggle-meta">
                        {t("environments.defaultFallbackHint")}
                      </p>
                      {state.originalIsDefault && (
                        <p className="admin-muted" style={{ marginTop: "0.25rem", fontSize: "0.75rem" }}>
                          {t("environments.removeDefaultHint")}
                        </p>
                      )}
                    </div>
                  </div>
                </section>

                <div className="admin-environment-source-note">
                  <strong>{t("environments.currentSourceLabel")}</strong>
                  <EnvironmentPreview environment={state.environment ?? { hdrAsset: selectedAsset, hdrReady: Boolean(selectedAsset), warnings: [] }} large />
                  <span>{selectedAsset?.key ?? state.form.hdrUrl}</span>
                </div>
              </div>

              <div className="admin-form-actions admin-form-actions--modal-footer">
                <button type="submit" className="admin-assets-button admin-assets-button--primary" disabled={!canSave}>
                  <CheckCheck size={14} />
                  {state.saving ? t("assets.saving") : t("environments.saveChanges")}
                </button>
                <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={requestClose}>
                  <X size={14} />
                  {t("actions.cancel", { ns: "common" })}
                </button>
              </div>
            </form>
          )}
        </div>
    </Modal>
    </>
  );
}

function CreateEnvironmentDialog({ adminApiKey, saving, error, onConfirm, onCancel }) {
  const { t } = useTranslation("admin");
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [selectedAsset, setSelectedAsset] = useState(null);
  const fetchHdrOptions = useCallback((query) => fetchHdrAssetOptions(adminApiKey, query), [adminApiKey]);

  const canSubmit = id.trim() && name.trim() && selectedAsset && !saving;

  function handleSubmit(event) {
    event.preventDefault();
    if (!canSubmit) return;
    onConfirm({ id: id.trim(), name: name.trim(), hdrUrl: selectedAsset.label });
  }

  return (
    <Modal title={t("environments.createDialogTitle")} size="sm" onClose={onCancel} dismissable={!saving}>
      <p className="admin-dialog-desc">{t("environments.createDialogDesc")}</p>
      <form onSubmit={handleSubmit}>
        <div style={{ display: "grid", gap: "0.75rem", marginBottom: "0.75rem" }}>
          <label style={{ display: "grid", gap: "0.25rem" }}>
            <span style={{ fontSize: "0.8125rem", fontWeight: 600 }}>{t("environments.environmentIdLabel")} <span style={{ color: "var(--adm-muted)", fontWeight: 400 }}>{t("environments.environmentIdHint")}</span></span>
            <input type="text" value={id} autoFocus placeholder="studio" onChange={(e) => setId(e.target.value)} />
          </label>
          <label style={{ display: "grid", gap: "0.25rem" }}>
            <span style={{ fontSize: "0.8125rem", fontWeight: 600 }}>{t("environments.nameLabel")}</span>
            <input type="text" value={name} placeholder="Studio" onChange={(e) => setName(e.target.value)} />
          </label>
          <div style={{ display: "grid", gap: "0.25rem" }}>
            <span style={{ fontSize: "0.8125rem", fontWeight: 600 }}>{t("environments.hdrAssetLabel")}</span>
            <RemoteSearchSelect
              value={selectedAsset?.value ?? ""}
              onChange={(_value, option) => setSelectedAsset(option)}
              fetchOptions={fetchHdrOptions}
              selectedOption={selectedAsset}
              emptyOptionLabel={t("environments.selectReadyHdrAsset")}
              searchLabel={t("environments.hdrSearchLabel")}
              selectLabel={t("environments.hdrAssetLabel")}
              helpText={(shown, total) => t("environments.hdrSearchHint", { shown, total })}
            />
          </div>
        </div>
        {error && <AdminError error={error} />}
        <div className="admin-dialog-actions">
          <button type="button" onClick={onCancel} disabled={saving}>{t("actions.cancel", { ns: "common" })}</button>
          <button type="submit" disabled={!canSubmit}>{saving ? t("products.creating") : t("environments.createEnvironment")}</button>
        </div>
      </form>
    </Modal>
  );
}

function FilterSelect({ label, value, options, onChange, className = "admin-assets-filter-field" }) {
  return (
    <label className={className}>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}


function EnvironmentPreview({ environment, large = false }) {
  const { t } = useTranslation("admin");
  const url = environment?.hdrAsset?.previewImage?.publicUrl ?? null;
  const ready = environment?.hdrReady === true || Boolean(url);
  const tone = ready ? "ready" : getEnvironmentWarnings(environment).length > 0 ? "error" : "empty";
  return (
    <div className={`admin-assets-preview admin-assets-preview--${tone}${large ? " admin-assets-preview--large" : ""}`}>
      {url ? (
        <img className="admin-assets-image-thumb" src={url} alt="" loading="lazy" />
      ) : (
        <div className="admin-assets-preview__empty" role="status" aria-label={ready ? t("environments.hdrReadyAriaLabel") : t("environments.noHdrPreviewAriaLabel")}>
          {tone === "error" ? <TriangleAlert size={16} /> : <Filter size={16} />}
          <span>{ready ? t("environments.hdrBadge") : t("environments.noImageBadge")}</span>
        </div>
      )}
    </div>
  );
}

function EnvironmentWarningState({ environment }) {
  const { t } = useTranslation("admin");
  const warnings = getEnvironmentWarnings(environment);
  if (environment._hdrState === "READY") {
    return <span className="admin-assets-preview-badge admin-assets-preview-badge--ready">{t("status.READY", { ns: "common" })}</span>;
  }
  return (
    <span className="admin-assets-preview-badge admin-assets-preview-badge--error" title={warnings.map((warning) => formatEnvironmentWarning(t, warning)).join(", ")}>
      <TriangleAlert size={14} />
      {environment._hdrState === "UNLINKED" ? t("environments.hdrStateUnlinked") : t("environments.warningBadge")}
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
  const { t } = useTranslation("admin");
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
        <button type="button" aria-label={t("environments.increaseValue")} onClick={() => nudge(1)}>
          <ChevronUp size={13} />
        </button>
        <button type="button" aria-label={t("environments.decreaseValue")} onClick={() => nudge(-1)}>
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

// Shared by EnvironmentEditorModal and CreateEnvironmentDialog's HDR pickers
// — searches server-side (kind=HDR, status=READY, q) instead of fetching one
// capped page and filtering client-side, so a catalog with more READY HDR
// assets than a single page still lets every one of them be found.
function fetchHdrAssetOptions(adminApiKey, query) {
  return loadAdminAssetsPage(adminApiKey, { kind: "HDR", status: "READY", q: query, limit: 50 }).then((res) => ({
    options: (res.data ?? []).map((asset) => ({ value: asset.id, label: asset.key })),
    total: res.total ?? 0,
  }));
}

function getEnvironmentWarnings(environment) {
  return environment?.warnings ?? [];
}

function formatEnvironmentWarning(t, warning) {
  return t(`environments.warning.${warning}`, { defaultValue: warning.replaceAll("_", " ").toLowerCase() });
}

function formatLightingSummary(environment) {
  return [
    { label: "Amb", value: formatNumber(environment.ambientIntensity) },
    { label: "Dir", value: formatNumber(environment.directionalIntensity) },
    { label: "Env", value: formatNumber(environment.environmentIntensity) },
    { label: "Blur", value: formatNumber(environment.backgroundBlurriness) },
  ];
}

function archiveButtonLabel(t, environment, archivingId) {
  if (environment.isDefault) return t("environments.archiveDefaultDisabled");
  if (environment.status === "ARCHIVED") return t("environments.archiveAlreadyArchived");
  if (archivingId === environment.id) return t("environments.archivingEnvironment");
  return t("environments.archiveEnvironment");
}

function formatNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(2).replace(/\.?0+$/, "") : "-";
}

function formatSteppedNumber(value, step) {
  const decimals = String(step).split(".")[1]?.length ?? 0;
  return value.toFixed(decimals).replace(/\.?0+$/, "");
}
