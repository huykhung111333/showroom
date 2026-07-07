import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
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

const ENVIRONMENT_FILTER_VALUES = {
  status: ["ALL", "PUBLIC", "DRAFT", "ARCHIVED"],
  hdrState: ["ALL", "READY", "WARNING", "UNLINKED"],
  defaultState: ["ALL", "DEFAULT", "NON_DEFAULT"],
};

function useEnvironmentFilterOptions() {
  const { t } = useTranslation("admin");
  return {
    status: ENVIRONMENT_FILTER_VALUES.status.map((value) => ({
      value,
      label: value === "ALL" ? t("environments.filterStatusLabel") : t(`status.${value}`, { ns: "common" }),
    })),
    hdrState: ENVIRONMENT_FILTER_VALUES.hdrState.map((value) => ({
      value,
      label: value === "ALL"
        ? t("environments.filterHdrStateLabel")
        : value === "READY"
          ? t("environments.hdrStateReady")
          : value === "WARNING"
            ? t("environments.hdrStateWarning")
            : t("environments.hdrStateUnlinked"),
    })),
    defaultState: ENVIRONMENT_FILTER_VALUES.defaultState.map((value) => ({
      value,
      label: value === "ALL" || value === "DEFAULT" ? t("environments.defaultOnly") : t("environments.nonDefault"),
    })),
  };
}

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
  const { t } = useTranslation("admin");
  const filterOptions = useEnvironmentFilterOptions();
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
      toast?.(t("environments.toastArchived", { name: archiveTarget.name }));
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

      await refreshEnvironments();
      setEditor((current) => ({ ...current, saving: false }));
      toast?.(t("environments.toastSaved"));
      closeEditor();
    } catch (error) {
      setEditor((current) => ({ ...current, saving: false, error }));
    }
  }

  return (
    <section className="admin-card admin-assets-card admin-environments-card">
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
      {state.loading && <p className="admin-muted">{t("environments.loading")}</p>}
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
                  placeholder={t("environments.searchPlaceholder")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </span>
            </label>
            <div className="admin-assets-toolbar__summary" aria-label={t("environments.searchResultsSummaryAriaLabel")}>
              <span>{t("assets.resultsCount", { count: filtered.length })}</span>
              <span>{t("assets.totalCount", { count: state.items.length })}</span>
            </div>
            <div className="admin-assets-actions">
              <button
                type="button"
                className="admin-assets-button admin-assets-button--primary"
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
                onClick={() => setFilters(ENVIRONMENT_LIST_OPTIONS.initialFilters)}
              >
                {t("products.clearFilters")}
              </button>
            </div>
            <div className="admin-assets-filters__grid">
              <FilterSelect label={t("environments.filterStatusLabel")} value={filters.status} options={filterOptions.status} onChange={(value) => updateFilter("status", value)} />
              <FilterSelect label={t("environments.filterHdrStateLabel")} value={filters.hdrState} options={filterOptions.hdrState} onChange={(value) => updateFilter("hdrState", value)} />
              <FilterSelect label={t("environments.filterDefaultLabel")} value={filters.defaultState} options={filterOptions.defaultState} onChange={(value) => updateFilter("defaultState", value)} />
            </div>
          </div>

          {state.items.length === 0 && <p className="admin-muted">{t("environments.emptyNoEnvironments")}</p>}
          {state.items.length > 0 && filtered.length === 0 && <p className="admin-muted">{t("environments.emptyNoMatch")}</p>}
          {filtered.length > 0 && (
            <div className="admin-table-wrapper">
              <table className="admin-table admin-assets-table admin-environments-table">
                <thead>
                  <tr>
                    <th>{t("environments.colPreview")}</th>
                    <SortableHeader label={t("environments.colEnvironment")} column="name" sort={sort} onToggle={toggleSort} />
                    <th>{t("environments.colHdrSource")}</th>
                    <SortableHeader label={t("products.statusLabel")} column="status" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label={t("environments.colLighting")} column="lighting" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label={t("environments.colHdrState")} column="hdrState" sort={sort} onToggle={toggleSort} />
                    <th aria-label={t("actions.actionsColumnLabel", { ns: "common" })} />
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
                      <td className="admin-row-actions admin-row-actions--icon">
                        <button
                          type="button"
                          className="admin-assets-button admin-assets-button--ghost admin-assets-button--icon"
                          aria-label={t("environments.editEnvironment")}
                          title={t("environments.editEnvironment")}
                          onClick={() => openEditor(environment.id)}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="admin-assets-button admin-assets-button--danger admin-assets-button--icon"
                          aria-label={archiveButtonLabel(t, environment, archivingId)}
                          title={archiveButtonLabel(t, environment, archivingId)}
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
  const { t } = useTranslation("admin");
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
        title={t("environments.discardDialogTitle")}
        description={t("environments.discardDialogDesc")}
        confirmLabel={t("environments.discardConfirm")}
        confirmVariant="danger"
        onConfirm={() => { setShowDiscardConfirm(false); onClose(); }}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    )}
    <div
      className="admin-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t("environments.editEnvironmentDialogTitle")}
      onMouseDown={handleBackdropPointerDown}
    >
      <div className="admin-dialog admin-dialog--wide admin-asset-dialog admin-environment-dialog">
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
                      <select
                        aria-label={t("environments.hdrSourceAssetLabel")}
                        value={selectedAsset?.id ?? ""}
                        onChange={(event) => {
                          const asset = assets.find((item) => item.id === event.target.value);
                          onUpdate("hdrAssetId", asset?.id ?? "");
                          onUpdate("hdrUrl", asset?.key ?? state.form.hdrUrl);
                        }}
                      >
                        <option value="">{t("environments.selectHdrAsset")}</option>
                        {assets.map((asset) => (
                          <option key={asset.id} value={asset.id}>{asset.key}</option>
                        ))}
                      </select>
                      {assets.length === 0 && (
                        <p className="admin-muted" style={{ marginTop: "0.35rem" }}>
                          {t("environments.noReadyHdrAssets")}
                        </p>
                      )}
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
      </div>
    </div>
    </>
  );
}

function CreateEnvironmentDialog({ assets, saving, error, onConfirm, onCancel }) {
  const { t } = useTranslation("admin");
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
    <div className="admin-modal-overlay" role="dialog" aria-modal="true" aria-label={t("environments.createDialogTitle")} onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="admin-dialog">
        <div className="admin-dialog-inner">
          <h3 className="admin-dialog-title">{t("environments.createDialogTitle")}</h3>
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
              <label style={{ display: "grid", gap: "0.25rem" }}>
                <span style={{ fontSize: "0.8125rem", fontWeight: 600 }}>{t("environments.hdrAssetLabel")}</span>
                {assets.length === 0 ? (
                  <p className="admin-muted">{t("environments.noReadyHdrAssetsShort")}</p>
                ) : (
                  <select value={hdrAssetId} onChange={(e) => setHdrAssetId(e.target.value)}>
                    <option value="">{t("environments.selectReadyHdrAsset")}</option>
                    {assets.map((a) => <option key={a.id} value={a.id}>{a.key}</option>)}
                  </select>
                )}
              </label>
            </div>
            {error && <AdminError error={error} />}
            <div className="admin-dialog-actions">
              <button type="button" onClick={onCancel} disabled={saving}>{t("actions.cancel", { ns: "common" })}</button>
              <button type="submit" disabled={!canSubmit}>{saving ? t("products.creating") : t("environments.createEnvironment")}</button>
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
  const { t } = useTranslation("admin");
  const active = sort.key === column;
  const direction = active ? sort.direction : null;
  return (
    <th aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none"}>
      <button
        type="button"
        className={`admin-table-sort${active ? " admin-table-sort--active" : ""}`}
        aria-pressed={active}
        title={active ? `${label}: ${direction}` : t("products.sortNoneTitle", { label })}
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
