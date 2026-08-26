import { Fragment, useCallback, useState } from "react";
import {
  Archive,
  Copy,
  EyeOff,
  ExternalLink,
  Filter,
  Globe2,
  ImageOff,
  LayoutGrid,
  List,
  LoaderCircle,
  Monitor,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Undo2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  AdminError,
  CompactPager,
  ConfirmDialog,
  EmptyState,
  Modal,
  SortableHeader,
  StatusBadge,
  useToast,
} from "./AdminCommon";
import { ActionMenu } from "./primitives/ActionMenu.jsx";
import { AdminListWorkspace } from "./primitives/AdminListWorkspace.jsx";
import { CatalogFilterRow } from "./primitives/CatalogFilterRow.jsx";
import { CatalogListContext, CatalogListToolbar, CatalogViewModeSwitch } from "./primitives/CatalogListToolbar.jsx";
import { CatalogTableFrame, CatalogTableLoadingRows } from "./primitives/CatalogTableFrame.jsx";
import { FormField } from "./primitives/FormField.jsx";
import { VisualProvenanceBadge } from "./primitives/VisualProvenanceBadge.jsx";
import { useAdminListSearch } from "./primitives/useAdminListSearch.js";
import { useAdminResourceList } from "./primitives/useAdminResourceList.js";
import { useCatalogListUrlState } from "./primitives/useCatalogListUrlState.js";
import { useCatalogPageBounds } from "./primitives/useCatalogPageBounds.js";
import { createShowroom, deleteShowroom, duplicateShowroom, loadAdminShowrooms, setShowroomStatus } from "./adminApi";

// Lifecycle transitions offered per current status, mirroring the backend
// allow-list in showroomService.transitionShowroomStatus. `confirmKey` is set
// for transitions that take a showroom offline (see admin.showrooms.action.*
// in the i18n locale files for aria/confirm/toast text per key).
function statusActions(status) {
  switch (status) {
    case "PUBLISHED":
      return [
        { status: "UNLISTED", key: "unlist", Icon: EyeOff },
        { status: "DRAFT", key: "unpublish", Icon: Undo2, hasConfirm: true },
        { status: "ARCHIVED", key: "archiveLive", Icon: Archive, hasConfirm: true },
      ];
    case "UNLISTED":
      return [
        { status: "PUBLISHED", key: "relist", Icon: Globe2 },
        { status: "DRAFT", key: "unpublish", Icon: Undo2, hasConfirm: true },
        { status: "ARCHIVED", key: "archiveLive", Icon: Archive, hasConfirm: true },
      ];
    case "DRAFT":
      return [
        { status: "ARCHIVED", key: "archiveDraft", Icon: Archive, hasConfirm: true },
      ];
    case "ARCHIVED":
      return [
        { status: "DRAFT", key: "restore", Icon: RotateCcw },
      ];
    default:
      return [];
  }
}

const PAGE_SIZE = 20;
const SHOWROOM_STATUS_VALUES = ["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED"];
const SHOWROOM_SPACE_TYPE_VALUES = ["INFINITE_STUDIO", "BOUNDED_ROOM", "TEMPLATE"];
export function ShowroomsPage({ adminApiKey, cacheScope = null, onNavigate, search }) {
  const { t } = useTranslation("admin");
  const catalog = useCatalogListUrlState({
    path: "/admin/showrooms",
    search,
    onNavigate,
    pageSize: PAGE_SIZE,
    views: ["table", "cards"],
  });
  const { status: statusFilter, q, sort, order, limit, offset, view: viewMode, search: catalogSearch } = catalog;
  const catalogParams = new URLSearchParams(catalogSearch);
  const spaceTypeFilter = catalogParams.get("spaceType") ?? "";
  const missingPreview = catalogParams.get("missingPreview") === "true";
  const [actionId, setActionId] = useState(null);
  const [actionErrors, setActionErrors] = useState({});
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [statusTarget, setStatusTarget] = useState(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(() => Boolean(statusFilter || spaceTypeFilter || missingPreview));
  const toast = useToast();
  const loadPage = useCallback(async ({ signal }) => {
    const body = await loadAdminShowrooms(adminApiKey, {
      limit,
      offset,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(spaceTypeFilter ? { spaceType: spaceTypeFilter } : {}),
      ...(missingPreview ? { missingPreview: true } : {}),
      ...(q ? { q } : {}),
      ...(sort ? { sort, order } : {}),
      signal,
    });
    return body;
  }, [adminApiKey, limit, missingPreview, offset, order, q, sort, spaceTypeFilter, statusFilter]);
  const [queryInput, setQueryInput] = useAdminListSearch({ query: q, search: catalogSearch, path: "/admin/showrooms", onNavigate });
  const {
    items,
    total,
    setItems,
    setTotal,
    error,
    hasLoadedResponse,
    initialLoading,
    refreshing,
    retry: retryShowrooms,
    dismissError,
    refresh,
    invalidateCache,
  } = useAdminResourceList({ adminApiKey, cacheScope, list: "showrooms", search: catalogSearch, loadPage });
  const loading = initialLoading || refreshing;

  function updateFilter(name, value) {
    catalog.navigate({ [name]: value });
  }

  function toggleSort(column) {
    const next = sort !== column ? "asc" : order === "asc" ? "desc" : null;
    catalog.navigate(next ? { sort: column, order: next } : { sort: "", order: "" });
  }

  function paginate(newOffset) {
    catalog.navigate({ offset: newOffset > 0 ? String(newOffset) : "" });
  }

  function clearFilters() {
    catalog.navigate({ status: "", spaceType: "", missingPreview: "" });
  }

  function setMissingPreviewFilter(enabled) {
    if (enabled) setFiltersOpen(true);
    catalog.navigate({ missingPreview: enabled ? "true" : "" });
  }

  const activeFilterCount = [statusFilter, spaceTypeFilter, missingPreview].filter(Boolean).length;
  const hasPrev = offset > 0;
  const hasNext = offset + limit < total;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + items.length, total);
  const missingPreviewCount = items.filter((showroom) => !showroom.thumbnailUrl).length;
  const sortState = { key: sort || null, direction: order };
  useCatalogPageBounds({ hasLoadedResponse, total, itemCount: items.length, offset, limit, navigate: catalog.navigate });

  async function createNew(name) {
    setActionId("new");
    setCreateError(null);
    try {
      const showroom = await createShowroom({ name: name.trim() }, adminApiKey);
      setShowCreateDialog(false);
      onNavigate(`/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`);
    } catch (err) {
      setCreateError(err);
      setActionId(null);
    }
  }

  async function duplicate(item) {
    setActionId(item.id);
    setActionErrors((current) => ({ ...current, [item.id]: null }));
    try {
      await duplicateShowroom(item.id, `Copy of ${item.name}`, adminApiKey);
      // Reload to reflect server sort order rather than prepending optimistically.
      await refresh();
      toast?.(t("showrooms.toastDuplicated", { name: item.name }));
    } catch (err) {
      setActionErrors((current) => ({ ...current, [item.id]: err }));
    } finally {
      setActionId(null);
    }
  }

  async function lifecycle(item, actionKey) {
    setActionId(item.id);
    setActionErrors((current) => ({ ...current, [item.id]: null }));
    try {
      const targetStatus = statusActions(item.status).find((a) => a.key === actionKey)?.status;
      const updated = await setShowroomStatus(item.id, targetStatus, adminApiKey);
      setItems((current) => current.map((entry) =>
        entry.id === item.id ? { ...entry, status: updated.status, publishedAt: updated.publishedAt } : entry,
      ));
      invalidateCache();
      toast?.(t(`showrooms.action.${actionKey}.toastMessage`, { name: item.name }));
    } catch (err) {
      setActionErrors((current) => ({ ...current, [item.id]: err }));
    } finally {
      setActionId(null);
    }
  }

  function runLifecycle(item, action) {
    if (action.hasConfirm) {
      setStatusTarget({ item, action });
      return;
    }
    lifecycle(item, action.key);
  }

  async function confirmStatusChange() {
    if (!statusTarget) return;
    const { item, action } = statusTarget;
    setStatusTarget(null);
    await lifecycle(item, action.key);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleteTarget(null);
    setActionId(target.id);
    setActionErrors((current) => ({ ...current, [target.id]: null }));
    try {
      await deleteShowroom(target.id, adminApiKey);
      setItems((current) => current.filter((entry) => entry.id !== target.id));
      setTotal((current) => Math.max(0, current - 1));
      invalidateCache();
      toast?.(t("showrooms.toastDeleted", { name: target.name }));
    } catch (err) {
      setActionErrors((current) => ({ ...current, [target.id]: err }));
    } finally {
      setActionId(null);
    }
  }

  function updateViewMode(nextViewMode) {
    catalog.navigate({ view: nextViewMode });
  }

  function showroomActionItems(item) {
    const canDelete = ["DRAFT", "ARCHIVED"].includes(item.status);
    return [
      ...(item.status === "PUBLISHED" ? [{
        key: "open-public",
        label: t("showrooms.openPublicShowroom"),
        icon: ExternalLink,
        href: `/showrooms/${encodeURIComponent(item.slug || item.id)}`,
      }] : []),
      {
        key: "duplicate",
        label: actionId === item.id ? t("showrooms.duplicatingShowroom") : t("showrooms.duplicateShowroom"),
        icon: Copy,
        disabled: actionId === item.id,
        onSelect: () => duplicate(item),
      },
      ...statusActions(item.status).map((action) => ({
        key: action.status,
        label: t(`showrooms.action.${action.key}.aria`),
        icon: action.Icon,
        disabled: actionId === item.id,
        onSelect: () => runLifecycle(item, action),
      })),
      {
        key: "delete",
        label: canDelete ? t("assets.deleteAsset") : t("showrooms.cannotDelete", { status: item.status }),
        icon: Trash2,
        danger: true,
        disabled: actionId === item.id || !canDelete,
        onSelect: () => setDeleteTarget(item),
      },
    ];
  }

  return (
    <section className="admin-list-page admin-list-page--viewport admin-showrooms-list" aria-busy={loading}>
      {deleteTarget && (
        <ConfirmDialog
          title={t("showrooms.deleteDialogTitle")}
          description={t("showrooms.deleteDialogDesc", { name: deleteTarget.name })}
          confirmLabel={t("assets.deleteConfirm")}
          confirmVariant="danger"
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      )}
      {statusTarget && (
        <ConfirmDialog
          title={t(`showrooms.action.${statusTarget.action.key}.aria`)}
          description={t(`showrooms.action.${statusTarget.action.key}.confirmBody`, { name: statusTarget.item.name })}
          confirmLabel={t(`showrooms.action.${statusTarget.action.key}.confirmButton`)}
          confirmVariant={statusTarget.action.status === "ARCHIVED" ? "danger" : undefined}
          onConfirm={confirmStatusChange}
          onCancel={() => setStatusTarget(null)}
        />
      )}
      {showCreateDialog && (
        <CreateShowroomDialog
          creating={actionId === "new"}
          error={createError}
          onConfirm={createNew}
          onCancel={() => { setCreateError(null); setShowCreateDialog(false); }}
        />
      )}

      {!initialLoading && error && actionId !== "new" && (
        <div className="admin-showrooms-list-error">
          <AdminError error={error} onDismiss={dismissError} />
          <button type="button" className="admin-assets-button" onClick={retryShowrooms} disabled={loading}>
            {loading ? t("products.retrying") : t("products.retry")}
          </button>
        </div>
      )}

      <AdminListWorkspace
        className="admin-showrooms-workspace"
        filtersOpen={filtersOpen}
        toolbar={
        <CatalogListToolbar label={t("showrooms.filtersAriaLabel")}>
          <label className="admin-assets-toolbar__search">
            <span className="admin-assets-searchbox">
              <Search size={15} aria-hidden="true" />
              <input
                className="admin-list-search admin-assets-toolbar__search-input"
                type="search"
                aria-label={t("showrooms.searchPlaceholder")}
                placeholder={t("showrooms.searchPlaceholder")}
                value={queryInput}
                onChange={(event) => setQueryInput(event.target.value)}
              />
            </span>
          </label>
          <button
            type="button"
            className={`admin-assets-button admin-list-toolbar__filter-toggle${activeFilterCount > 0 ? " is-active" : ""}`}
            aria-label={t("products.filtersHeading")}
            aria-expanded={filtersOpen}
            aria-controls="showroom-filters"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <Filter size={14} aria-hidden="true" />
            <span>{t("products.filtersHeading")}</span>
            {activeFilterCount > 0 && <span className="admin-list-toolbar__filter-count">{activeFilterCount}</span>}
          </button>
          <CatalogListContext>
            <strong>{initialLoading ? t("showrooms.loading") : t("showrooms.resultsSummary", { total, start: rangeStart, end: rangeEnd })}</strong>
            {!initialLoading && missingPreviewCount > 0 && (
              <button
                type="button"
                className="admin-list-catalog-context__action admin-showrooms-missing-preview-action"
                aria-label={t("showrooms.filterMissingPreviews")}
                aria-pressed={missingPreview}
                onClick={() => setMissingPreviewFilter(!missingPreview)}
              >
                <ImageOff size={13} aria-hidden="true" />
                <span>{t("showrooms.missingPreviewsInPage", { count: missingPreviewCount })}</span>
              </button>
            )}
          </CatalogListContext>
          <div className="admin-list-toolbar__pagination" aria-label={t("products.paginationSummaryAriaLabel")}>
            <span
              className={`admin-list-toolbar__refreshing${refreshing ? " admin-list-toolbar__refreshing--visible" : ""}`}
              role={refreshing ? "status" : undefined}
              aria-hidden={!refreshing}
            >
              <LoaderCircle className="admin-list-toolbar__refreshing-icon" size={13} aria-hidden="true" />
              <span className="sr-only">{t("showrooms.refreshing")}</span>
            </span>
            <CompactPager
              hasPrev={hasPrev}
              hasNext={hasNext}
              onPrev={() => paginate(Math.max(0, offset - limit))}
              onNext={() => paginate(offset + limit)}
            />
          </div>
          <div className="admin-assets-actions">
            <CatalogViewModeSwitch
              label={t("showrooms.viewModeAriaLabel")}
              value={viewMode}
              onChange={updateViewMode}
              modes={[
                { value: "table", label: t("showrooms.tableView"), Icon: List },
                { value: "cards", label: t("showrooms.cardView"), Icon: LayoutGrid },
              ]}
            />
            <button
              type="button"
              className="admin-assets-button admin-assets-button--primary"
              aria-label={actionId === "new" ? t("products.creating") : t("showrooms.newShowroom")}
              title={actionId === "new" ? t("products.creating") : t("showrooms.newShowroom")}
              disabled={actionId === "new"}
              onClick={() => { setCreateError(null); setShowCreateDialog(true); }}
            >
              <Plus size={14} aria-hidden="true" />
              <span className="admin-assets-button__label">{actionId === "new" ? t("products.creating") : t("showrooms.newShowroom")}</span>
            </button>
          </div>
        </CatalogListToolbar>
        }

        filters={(
          <CatalogFilterRow
            id="showroom-filters"
            className="admin-showrooms-filters"
            label={t("products.filtersHeading")}
            activeCount={activeFilterCount}
            onClear={clearFilters}
            clearLabel={t("products.clearFilters")}
          >
              <label className="admin-assets-filter-field">
                <span>{t("products.statusLabel")}</span>
                <select className="admin-select" value={statusFilter} onChange={(event) => updateFilter("status", event.target.value)}>
                  <option value="">{t("products.allStatuses")}</option>
                  {SHOWROOM_STATUS_VALUES.map((value) => (
                    <option key={value} value={value}>{t(`status.${value}`, { ns: "common" })}</option>
                  ))}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>{t("showrooms.spaceTypeLabel")}</span>
                <select className="admin-select" value={spaceTypeFilter} onChange={(event) => updateFilter("spaceType", event.target.value)}>
                  <option value="">{t("showrooms.allSpaceTypes")}</option>
                  {SHOWROOM_SPACE_TYPE_VALUES.map((value) => (
                    <option key={value} value={value}>{t(`showrooms.spaceType.${value}`)}</option>
                  ))}
                </select>
              </label>
              <label className="admin-assets-filter-check">
                <input
                  type="checkbox"
                  checked={missingPreview}
                  onChange={(event) => setMissingPreviewFilter(event.target.checked)}
                />
                <span>{t("showrooms.missingPreviewFilter")}</span>
              </label>
          </CatalogFilterRow>
        )}
      >

        {initialLoading && <span className="sr-only" role="status">{t("showrooms.loading")}</span>}

        {hasLoadedResponse && items.length === 0 && total === 0 && !statusFilter && !spaceTypeFilter && !missingPreview && !q && (
          <EmptyState
            icon={Monitor}
            title={t("showrooms.emptyTitle")}
            description={t("showrooms.emptyDesc")}
            action={
              <button type="button" className="admin-assets-button admin-assets-button--primary" onClick={() => { setCreateError(null); setShowCreateDialog(true); }}>
                <Plus size={14} />
                {t("showrooms.newShowroom")}
              </button>
            }
          />
        )}

        {hasLoadedResponse && items.length === 0 && (total > 0 || statusFilter || spaceTypeFilter || missingPreview || q) && (
          <p className="admin-catalog-empty-match">{q.trim() ? t("showrooms.emptySearchMatch") : t("showrooms.emptyFilterMatch")}</p>
        )}

        {(initialLoading || items.length > 0) && (
          <div className="admin-list-results admin-showrooms-results">
            {viewMode === "cards" ? (
              <ShowroomCardGrid
                showrooms={items}
                initialLoading={initialLoading}
                actionErrors={actionErrors}
                onEdit={(item) => onNavigate(`/admin/showrooms/${encodeURIComponent(item.id)}/edit`)}
                showroomActionItems={showroomActionItems}
              />
            ) : (
              <CatalogTableFrame tableClassName="admin-assets-table admin-showrooms-table">
                <colgroup>
                  <col className="admin-showrooms-table__identity" />
                  <col className="admin-showrooms-table__space" />
                  <col className="admin-showrooms-table__status" />
                  <col className="admin-showrooms-table__updated" />
                  <col className="admin-showrooms-table__actions" />
                </colgroup>
                <thead>
                  <tr>
                    <SortableHeader label={t("showrooms.colShowroom")} column="name" sort={sortState} onToggle={toggleSort} />
                    <th><span className="admin-showrooms-table__header-label">{t("showrooms.colSpaceType")}</span></th>
                    <SortableHeader label={t("products.statusLabel")} column="status" sort={sortState} onToggle={toggleSort} />
                    <SortableHeader label={t("showrooms.colUpdated")} column="updatedAt" sort={sortState} onToggle={toggleSort} />
                    <th className="admin-showrooms-table__actions-header"><span className="admin-showrooms-table__header-label">{t("actions.actionsColumnLabel", { ns: "common" })}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {initialLoading && <CatalogTableLoadingRows columns={5} />}
                  {!initialLoading && items.map((item) => (
                    <Fragment key={item.id}>
                      <tr className="admin-assets-row">
                        <td className="admin-showrooms-table__identity">
                          <div className="admin-showrooms-table__identity-content">
                            <ShowroomPreview showroom={item} />
                            <div className="admin-assets-name-block">
                              <strong>{item.name}</strong>
                              <small>{item.slug ?? item.id}</small>
                            </div>
                          </div>
                        </td>
                        <td><ShowroomSpaceReference showroom={item} /></td>
                        <td><StatusBadge status={item.status} /></td>
                        <td><ShowroomUpdatedAt value={item.updatedAt} /></td>
                        <td className="admin-row-actions--icon">
                          <ShowroomActions
                            showroom={item}
                            onEdit={() => onNavigate(`/admin/showrooms/${encodeURIComponent(item.id)}/edit`)}
                            actionItems={showroomActionItems(item)}
                          />
                        </td>
                      </tr>
                      {actionErrors[item.id] && (
                        <tr className="admin-assets-row">
                          <td colSpan={5} className="admin-showrooms-row-error"><AdminError error={actionErrors[item.id]} /></td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </CatalogTableFrame>
            )}
          </div>
        )}
      </AdminListWorkspace>
    </section>
  );
}

function ShowroomActions({ showroom, onEdit, actionItems }) {
  const { t } = useTranslation("admin");
  return (
    <div className="admin-row-actions admin-row-actions--icon">
      <button
        type="button"
        className="admin-assets-button admin-list-visual-editor"
        aria-label={t("showrooms.editShowroom")}
        title={t("showrooms.editShowroom")}
        onClick={onEdit}
      >
        <Pencil size={14} aria-hidden="true" />
        <span>{t("showrooms.visualEditorShort")}</span>
      </button>
      <ActionMenu label={t("showrooms.moreShowroomActions", { name: showroom.name })} items={actionItems} />
    </div>
  );
}

function ShowroomPreview({ showroom, graphical = false }) {
  const { t } = useTranslation("admin");
  const [imageFailed, setImageFailed] = useState(false);
  if (showroom.thumbnailUrl && !imageFailed) {
    return (
      <div className="admin-showroom-preview admin-showroom-preview--ready">
        <img src={showroom.thumbnailUrl} alt={t("showrooms.thumbnailAlt", { name: showroom.name })} loading="lazy" onError={() => setImageFailed(true)} />
        <VisualProvenanceBadge visual={showroom.visual} />
      </div>
    );
  }
  return (
    <div className={`admin-showroom-preview admin-showroom-preview--empty${graphical ? " is-graphical" : ""}`} role="img" aria-label={t("showrooms.noThumbnail", { name: showroom.name })}>
      {showroom.visual?.status === "PENDING" || showroom.visual?.status === "PROCESSING" ? <LoaderCircle className="admin-visual-provenance__spinner" size={graphical ? 28 : 16} /> : <Monitor size={graphical ? 28 : 16} aria-hidden="true" />}
      <VisualProvenanceBadge visual={showroom.visual} compact={false} />
    </div>
  );
}

function ShowroomCardGrid({ showrooms, initialLoading, actionErrors, onEdit, showroomActionItems }) {
  const { t } = useTranslation("admin");
  const formatDate = useFormatDate();

  return (
    <div className="admin-list-card-grid" role="list" aria-label={t("showrooms.cardsAriaLabel")}>
      {initialLoading && <ShowroomCardLoadingGrid cards={6} />}
      {!initialLoading && showrooms.map((showroom) => (
        <div className="admin-showroom-card-grid__item" key={showroom.id} role="listitem">
          <article className={`admin-list-card${showroom.thumbnailUrl ? "" : " admin-list-card--missing-preview"}`}>
            <div className={`admin-list-card__preview${showroom.thumbnailUrl ? "" : " admin-list-card__preview--empty"}`}><ShowroomPreview showroom={showroom} graphical /></div>
            <div className="admin-list-card__content">
              <div className="admin-list-card__header">
                <div>
                  <h2 className="admin-showroom-card__title">{showroom.name}</h2>
                  <code className="admin-showroom-card__slug" title={showroom.slug ?? showroom.id}>{showroom.slug ?? showroom.id}</code>
                </div>
                <StatusBadge status={showroom.status} />
              </div>
              <dl className="admin-list-card__details">
                <div>
                  <dt>{t("showrooms.colSpaceType")}</dt>
                  <dd>{t(`showrooms.spaceType.${showroom.spaceType}`, { defaultValue: showroom.spaceType ?? "-" })}</dd>
                </div>
                <div>
                  <dt>{t("showrooms.colPlacements")}</dt>
                  <dd>{showroom.placements?.length ?? 0}</dd>
                </div>
                <div className="admin-showroom-card__updated-detail">
                  <dt>{t("showrooms.colUpdated")}</dt>
                  <dd>{formatDate(showroom.updatedAt)}</dd>
                </div>
              </dl>
            </div>
            <footer className="admin-list-card__actions">
              <ShowroomActions showroom={showroom} onEdit={() => onEdit(showroom)} actionItems={showroomActionItems(showroom)} />
            </footer>
          </article>
          {actionErrors[showroom.id] && <AdminError error={actionErrors[showroom.id]} />}
        </div>
      ))}
    </div>
  );
}

function ShowroomCardLoadingGrid({ cards }) {
  return Array.from({ length: cards }, (_, index) => (
    <article className="admin-list-card admin-list-card--loading" key={index} aria-hidden="true">
      <span className="admin-list-card__loading-preview admin-showroom-card__loading-preview skeleton" />
      <div className="admin-list-card__content">
        <div className="admin-list-card__header">
          <span className="admin-showroom-card__loading-title skeleton" />
          <span className="admin-showroom-card__loading-status skeleton" />
        </div>
        <div className="admin-list-card__details">
          <span className="admin-showroom-card__loading-detail skeleton" />
          <span className="admin-showroom-card__loading-detail skeleton" />
          <span className="admin-showroom-card__loading-detail skeleton" />
        </div>
      </div>
      <span className="admin-showroom-card__loading-action skeleton" />
    </article>
  ));
}

function ShowroomUpdatedAt({ value }) {
  const { i18n } = useTranslation("common");
  if (!value || Number.isNaN(new Date(value).getTime())) return <span className="admin-muted">—</span>;
  const locale = i18n.language?.startsWith("vi") ? "vi-VN" : "en-US";
  const formatted = new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(value));
  return <time className="admin-showrooms-updated-at" dateTime={value} title={value}>{formatted}</time>;
}

function ShowroomSpaceReference({ showroom }) {
  const { t } = useTranslation("admin");
  const spaceType = t(`showrooms.spaceType.${showroom.spaceType}`, { defaultValue: showroom.spaceType ?? "-" });
  const placements = showroom.placements?.length ?? 0;

  return (
    <div className="admin-showrooms-space-reference" title={spaceType}>
      <span className="admin-showrooms-space-reference__name">{spaceType}</span>
      <span className="admin-showrooms-space-reference__meta">{t("showrooms.placementsSummary", { count: placements })}</span>
    </div>
  );
}

function CreateShowroomDialog({ creating, error, onConfirm, onCancel }) {
  const { t } = useTranslation("admin");
  const [name, setName] = useState("");
  const trimmed = name.trim();

  function handleSubmit(event) {
    event.preventDefault();
    if (!trimmed || creating) return;
    onConfirm(trimmed);
  }

  return (
    <Modal title={t("showrooms.createDialogTitle")} size="sm" onClose={onCancel} dismissable={!creating}>
      <p className="admin-dialog-desc">{t("showrooms.createDialogDesc")}</p>
      <form onSubmit={handleSubmit}>
        <FormField label={t("showrooms.nameLabel")}>
          <input
            type="text"
            value={name}
            autoFocus
            placeholder={t("showrooms.namePlaceholder")}
            onChange={(e) => setName(e.target.value)}
          />
        </FormField>
        {error && <AdminError error={error} />}
        <div className="admin-dialog-actions">
          <button type="button" onClick={onCancel} disabled={creating}>{t("actions.cancel", { ns: "common" })}</button>
          <button type="submit" disabled={!trimmed || creating}>
            {creating ? t("products.creating") : t("showrooms.createShowroom")}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function useFormatDate() {
  const { t, i18n } = useTranslation("common");
  return (value) => (value ? new Date(value).toLocaleString(i18n.language) : t("time.never"));
}
