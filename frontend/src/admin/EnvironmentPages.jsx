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
  LayoutGrid,
  List,
  LoaderCircle,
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
  CompactPager,
  SortableHeader,
  StatusBadge,
  useToast,
} from "./AdminCommon";
import { ActionMenu } from "./primitives/ActionMenu.jsx";
import { AdminListWorkspace } from "./primitives/AdminListWorkspace.jsx";
import { CatalogFilterRow } from "./primitives/CatalogFilterRow.jsx";
import { CatalogListContext, CatalogListToolbar, CatalogViewModeSwitch } from "./primitives/CatalogListToolbar.jsx";
import { CatalogTableFrame, CatalogTableLoadingRows } from "./primitives/CatalogTableFrame.jsx";
import { VisualProvenanceBadge } from "./primitives/VisualProvenanceBadge.jsx";
import { useAdminListSearch } from "./primitives/useAdminListSearch.js";
import { useAdminResourceList } from "./primitives/useAdminResourceList.js";
import { useCatalogListUrlState } from "./primitives/useCatalogListUrlState.js";
import { useCatalogPageBounds } from "./primitives/useCatalogPageBounds.js";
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

export function EnvironmentListPage({ adminApiKey, cacheScope = null, onNavigate, search }) {
  const { t } = useTranslation("admin");
  const filterOptions = useEnvironmentFilterOptions();
  const catalog = useCatalogListUrlState({
    path: "/admin/environments",
    search,
    onNavigate,
    pageSize: ENVIRONMENT_PAGE_SIZE,
    views: ["table", "cards"],
    legacyDefaultState: true,
    legacyModalKey: "edit",
  });
  const { status: statusFilter, q, sort, order, limit, offset, view: viewMode, modal, item: modalItem, search: catalogSearch } = catalog;
  const defaultStateFilter = new URLSearchParams(catalogSearch).get("isDefault") === "true"
    ? "DEFAULT"
    : new URLSearchParams(catalogSearch).get("isDefault") === "false" ? "NON_DEFAULT" : "";
  const editEnvironmentId = modal === "edit" ? modalItem : "";
  const [queryInput, setQueryInput] = useAdminListSearch({ query: q, search: catalogSearch, path: "/admin/environments", onNavigate });
  const [filtersOpen, setFiltersOpen] = useState(() => Boolean(statusFilter || defaultStateFilter));
  const [actionError, setActionError] = useState(null);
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
  const loadPage = useCallback(async ({ signal }) => {
    const res = await loadAdminEnvironments(adminApiKey, {
      limit,
      offset,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(defaultStateFilter ? { isDefault: defaultStateFilter === "DEFAULT" } : {}),
      ...(q ? { q } : {}),
      ...(sort ? { sort, order } : {}),
      signal,
    });
    return { data: res.data.map(withEnvironmentDisplayState), total: res.total };
  }, [adminApiKey, defaultStateFilter, limit, offset, order, q, sort, statusFilter]);
  const {
    items,
    total,
    error,
    hasLoadedResponse,
    initialLoading,
    refreshing,
    retry,
    dismissError,
    refresh,
    invalidateCache,
  } = useAdminResourceList({ adminApiKey, cacheScope, list: "environments", search: catalogSearch, loadPage });
  const searchParams = new URLSearchParams(catalogSearch);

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
  const hasPrev = offset > 0;
  const hasNext = offset + limit < total;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + items.length, total);
  useCatalogPageBounds({ hasLoadedResponse, total, itemCount: items.length, offset, limit, navigate: catalog.navigate });

  function updateFilter(key, value) {
    if (key === "defaultState") {
      catalog.navigate({ isDefault: value === "DEFAULT" ? "true" : value === "NON_DEFAULT" ? "false" : "" });
      return;
    }
    catalog.navigate({ [key]: value });
  }

  function clearFilters() {
    catalog.navigate({ status: "", isDefault: "" });
  }

  function toggleSort(column) {
    const next = sort !== column ? "asc" : order === "asc" ? "desc" : null;
    catalog.navigate(next ? { sort: column, order: next } : { sort: "", order: "" });
  }

  function paginate(newOffset) {
    catalog.navigate({ offset: newOffset > 0 ? String(newOffset) : "" });
  }

  function reload() {
    invalidateCache();
    return refresh();
  }

  function openEditor(environmentId) {
    catalog.navigate({ modal: "edit", item: environmentId });
  }

  function closeEditor() {
    catalog.navigate({ modal: "", item: "" });
  }

  async function confirmArchive() {
    if (!archiveTarget || archivingId) return;
    setArchivingId(archiveTarget.id);
    setActionError(null);
    try {
      await updateEnvironment(archiveTarget.id, { status: "ARCHIVED" }, adminApiKey);
      await reload();
      toast?.(t("environments.toastArchived", { name: archiveTarget.name }));
      setArchiveTarget(null);
    } catch (error) {
      setActionError(error);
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
    <section className="admin-list-page admin-list-page--viewport admin-environments-list">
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
      {(error || actionError) && (
        <div className="admin-products-list-error">
          <AdminError error={error ?? actionError} onDismiss={error ? dismissError : () => setActionError(null)} />
          {error && <button type="button" className="admin-assets-button" onClick={retry}>{t("retry")}</button>}
        </div>
      )}

      <AdminListWorkspace
        className="admin-environments-workspace"
        filtersOpen={filtersOpen}
        toolbar={(
          <CatalogListToolbar label={t("environments.filtersAriaLabel")}>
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
            <button
              type="button"
              className={`admin-assets-button admin-list-toolbar__filter-toggle${activeFilterCount > 0 ? " is-active" : ""}`}
              aria-expanded={filtersOpen}
              aria-controls="environment-filters"
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <Filter size={14} aria-hidden="true" />
              <span>{t("products.filtersHeading")}</span>
              {activeFilterCount > 0 && <span className="admin-list-toolbar__filter-count">{activeFilterCount}</span>}
            </button>
            <CatalogListContext>
              <strong>{t("pagination.rangeOfTotal", { ns: "common", start: rangeStart, end: rangeEnd, total })}</strong>
            </CatalogListContext>
            <div className="admin-list-toolbar__pagination">
              <span className={`admin-list-toolbar__refreshing${refreshing ? " admin-list-toolbar__refreshing--visible" : ""}`} aria-hidden={!refreshing}>
                <LoaderCircle className="admin-list-toolbar__refreshing-icon" size={13} aria-hidden="true" />
              </span>
              <CompactPager hasPrev={hasPrev} hasNext={hasNext} onPrev={() => paginate(Math.max(0, offset - limit))} onNext={() => paginate(offset + limit)} />
            </div>
            <div className="admin-assets-actions">
              <CatalogViewModeSwitch
                label={t("environments.viewModeAriaLabel")}
                value={viewMode}
                onChange={(view) => catalog.navigate({ view })}
                modes={[
                  { value: "table", label: t("environments.tableView"), Icon: List },
                  { value: "cards", label: t("environments.cardView"), Icon: LayoutGrid },
                ]}
              />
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
          </CatalogListToolbar>
        )}

        filters={filtersOpen ? (
          <CatalogFilterRow id="environment-filters" label={t("products.filtersHeading")} activeCount={activeFilterCount} onClear={clearFilters} clearLabel={t("products.clearFilters")}>
              <FilterSelect label={t("environments.filterDefaultLabel")} value={defaultStateFilter} options={filterOptions.defaultState} onChange={(value) => updateFilter("defaultState", value)} />
              <FilterSelect label={t("environments.filterStatusLabel")} value={statusFilter} options={filterOptions.status} onChange={(value) => updateFilter("status", value)} />
          </CatalogFilterRow>
        ) : null}
      >
        <div className="admin-list-results admin-environments-results">

          {!initialLoading && !error && !actionError && items.length === 0 && total === 0 && !q && activeFilterCount === 0 && (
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
          {!initialLoading && !error && !actionError && items.length === 0 && total === 0 && (q || activeFilterCount > 0) && (
            <p className="admin-catalog-empty-match">{t("environments.emptyNoMatch")}</p>
          )}
          {(initialLoading || items.length > 0) && (viewMode === "cards" ? (
            initialLoading ? <EnvironmentCardGridSkeleton /> :
            <EnvironmentCardGrid items={items} t={t} archivingId={archivingId} onEdit={openEditor} onArchive={setArchiveTarget} />
          ) : (
            <CatalogTableFrame tableClassName="admin-assets-table admin-environments-table">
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
                {initialLoading ? <CatalogTableLoadingRows columns={7} /> : items.map((environment) => (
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
            </CatalogTableFrame>
          ))}
          {items.length > 0 && (
            <div className="admin-catalog-bottom-pager"><CompactPager hasPrev={hasPrev} hasNext={hasNext} onPrev={() => paginate(Math.max(0, offset - limit))} onNext={() => paginate(offset + limit)} /></div>
          )}
        </div>
      </AdminListWorkspace>
    </section>
  );
}

function EnvironmentCardGrid({ items, t, archivingId, onEdit, onArchive }) {
  return (
    <div className="admin-list-card-grid admin-environments-card-grid" role="list" aria-label={t("environments.cardsAriaLabel")}>
      {items.map((environment) => (
        <div key={environment.id} className="admin-environment-card-grid__item" role="listitem">
          <article className="admin-list-card admin-environment-card">
            <div className="admin-list-card__preview"><EnvironmentPreview environment={environment} /></div>
            <div className="admin-list-card__content">
              <div className="admin-list-card__header">
              <div>
                  <h2 className="admin-environment-card__title">{environment.name}</h2>
                  <code className="admin-environment-card__id" title={environment.id}>{environment.id}</code>
                </div>
                <div className="admin-environment-card__status">
                  <StatusBadge status={environment.status ?? "PUBLIC"} />
                  {environment.isDefault && <span className="admin-badge badge--ready">{t("environments.defaultBadge")}</span>}
                </div>
              </div>
              <dl className="admin-list-card__details admin-environment-card__details">
                <div>
                  <dt>{t("environments.colHdrSource")}</dt>
                  <dd><code title={environment.hdrAsset?.key ?? environment.hdrUrl}>{environment.hdrAsset?.key ?? environment.hdrUrl}</code></dd>
                </div>
                <div>
                  <dt>{t("environments.colLighting")}</dt>
                  <dd>{formatLightingSummary(environment).map((item) => `${item.label}: ${item.value}`).join(" · ")}</dd>
                </div>
              </dl>
              <EnvironmentWarningState environment={environment} />
            </div>
            <footer className="admin-list-card__actions">
              <div className="admin-row-actions admin-row-actions--icon">
                <button type="button" className="admin-assets-button" onClick={() => onEdit(environment.id)}>
                  <Pencil size={14} aria-hidden="true" /><span>{t("environments.editEnvironment")}</span>
                </button>
                <ActionMenu items={[{
                  key: "archive",
                  label: archiveButtonLabel(t, environment, archivingId),
                  icon: Archive,
                  danger: true,
                  disabled: environment.isDefault || environment.status === "ARCHIVED" || archivingId === environment.id,
                  onSelect: () => onArchive(environment),
                }]} />
              </div>
            </footer>
          </article>
        </div>
      ))}
    </div>
  );
}

function EnvironmentCardGridSkeleton() {
  return (
    <div className="admin-list-card-grid admin-environments-card-grid" aria-busy="true" aria-label="Loading environments">
      {Array.from({ length: 6 }, (_, index) => (
        <article className="admin-list-card admin-list-card--loading" key={index} aria-hidden="true">
          <span className="admin-list-card__loading-preview skeleton" />
          <div className="admin-list-card__content">
            <div className="admin-list-card__header">
              <span className="admin-environment-card__loading-title skeleton" />
              <span className="admin-environment-card__loading-status skeleton" />
            </div>
            <div className="admin-list-card__details">
              <span className="admin-environment-card__loading-detail skeleton" />
              <span className="admin-environment-card__loading-detail skeleton" />
            </div>
          </div>
          <span className="admin-environment-card__loading-action skeleton" />
        </article>
      ))}
    </div>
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
      <select className="admin-select" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}


function EnvironmentPreview({ environment, large = false }) {
  const { t } = useTranslation("admin");
  const [imageFailed, setImageFailed] = useState(false);
  const url = environment?.visual?.url ?? environment?.hdrAsset?.previewImage?.publicUrl ?? null;
  const ready = environment?.hdrReady === true || Boolean(url);
  const tone = ready ? "ready" : getEnvironmentWarnings(environment).length > 0 ? "error" : "empty";
  return (
    <div className={`admin-assets-preview admin-assets-preview--${tone}${large ? " admin-assets-preview--large" : ""}`}>
      {url ? (
        <>
          {!imageFailed ? <img className="admin-assets-image-thumb" src={url} alt="" loading="lazy" onError={() => setImageFailed(true)} /> : null}
          {!imageFailed ? <VisualProvenanceBadge visual={environment.visual} /> : null}
          {imageFailed ? <div className="admin-assets-preview__empty" role="status"><TriangleAlert size={16} /><VisualProvenanceBadge visual={{ status: "FAILED" }} compact={false} /></div> : null}
        </>
      ) : (
        <div className="admin-assets-preview__empty" role="status" aria-label={ready ? t("environments.hdrReadyAriaLabel") : t("environments.noHdrPreviewAriaLabel")}>
          {environment?.visual?.status === "PENDING" || environment?.visual?.status === "PROCESSING" ? <LoaderCircle className="admin-visual-provenance__spinner" size={16} /> : tone === "error" ? <TriangleAlert size={16} /> : <Filter size={16} />}
          <span>{ready ? t("environments.hdrBadge") : t("environments.noImageBadge")}</span>
          <VisualProvenanceBadge visual={environment.visual} compact={false} />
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
