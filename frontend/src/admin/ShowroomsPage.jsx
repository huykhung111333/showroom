import { Fragment, useCallback, useEffect, useState } from "react";
import {
  Archive,
  Copy,
  EyeOff,
  Filter,
  Globe2,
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
import { DataTable } from "./primitives/DataTable.jsx";
import { FormField } from "./primitives/FormField.jsx";
import { buildListUrl, parseListParams } from "./adminListUrlParams.js";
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
const SEARCH_DEBOUNCE_MS = 300;

const SHOWROOM_STATUS_VALUES = ["DRAFT", "PUBLISHED", "UNLISTED", "ARCHIVED"];
const SHOWROOM_SPACE_TYPE_VALUES = ["INFINITE_STUDIO", "BOUNDED_ROOM", "TEMPLATE"];

export function ShowroomsPage({ adminApiKey, onNavigate, search }) {
  const { t } = useTranslation("admin");
  const formatDate = useFormatDate();
  const { status: statusFilter, q, sort, order, offset } = parseListParams(search);
  const searchParams = new URLSearchParams(search);
  const spaceTypeFilter = searchParams.get("spaceType") ?? "";
  const [queryInput, setQueryInput] = useState(q);
  const [queryInputSyncedTo, setQueryInputSyncedTo] = useState(q);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loadedKey, setLoadedKey] = useState(null);
  const [error, setError] = useState(null);
  const [actionId, setActionId] = useState(null);
  const [actionErrors, setActionErrors] = useState({});
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [statusTarget, setStatusTarget] = useState(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const toast = useToast();
  const loading = loadedKey !== search;

  if (q !== queryInputSyncedTo) {
    setQueryInputSyncedTo(q);
    setQueryInput(q);
  }

  useEffect(() => {
    if (queryInput === q) return undefined;
    const timer = setTimeout(() => {
      onNavigate(buildListUrl("/admin/showrooms", search, { q: queryInput }));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when the debounced value or the URL's own q changes
  }, [queryInput, q]);

  useEffect(() => {
    const controller = new AbortController();
    loadAdminShowrooms(adminApiKey, {
      limit: PAGE_SIZE,
      offset,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(spaceTypeFilter ? { spaceType: spaceTypeFilter } : {}),
      ...(q ? { q } : {}),
      ...(sort ? { sort, order } : {}),
      signal: controller.signal,
    })
      .then((body) => {
        setItems(body.data ?? []);
        setTotal(body.total ?? 0);
        setLoadedKey(search);
        setError(null);
        setActionErrors({});
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          setError(err);
          setLoadedKey(search);
        }
      });
    return () => controller.abort();
  }, [adminApiKey, search, offset, statusFilter, spaceTypeFilter, q, sort, order]);

  function updateFilter(name, value) {
    onNavigate(buildListUrl("/admin/showrooms", search, { [name]: value }));
  }

  function toggleSort(column) {
    const next = sort !== column ? "asc" : order === "asc" ? "desc" : null;
    onNavigate(buildListUrl("/admin/showrooms", search, next ? { sort: column, order: next } : { sort: "", order: "" }));
  }

  function paginate(newOffset) {
    onNavigate(buildListUrl("/admin/showrooms", search, { offset: newOffset > 0 ? String(newOffset) : "" }));
  }

  const clearFilters = useCallback(() => {
    onNavigate("/admin/showrooms");
  }, [onNavigate]);

  const activeFilterCount = [statusFilter, spaceTypeFilter].filter(Boolean).length;
  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_SIZE < total;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + items.length, total);
  const sortState = { key: sort || null, direction: order };

  function reload() {
    return loadAdminShowrooms(adminApiKey, {
      limit: PAGE_SIZE,
      offset,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(spaceTypeFilter ? { spaceType: spaceTypeFilter } : {}),
      ...(q ? { q } : {}),
      ...(sort ? { sort, order } : {}),
    }).then((body) => {
      setItems(body.data ?? []);
      setTotal(body.total ?? 0);
    });
  }

  async function createNew(name) {
    setActionId("new");
    setError(null);
    try {
      const showroom = await createShowroom({ name: name.trim() }, adminApiKey);
      onNavigate(`/admin/showrooms/${encodeURIComponent(showroom.id)}/edit`);
    } catch (err) {
      setError(err);
      setActionId(null);
    }
  }

  async function duplicate(item) {
    setActionId(item.id);
    setActionErrors((current) => ({ ...current, [item.id]: null }));
    try {
      await duplicateShowroom(item.id, `Copy of ${item.name}`, adminApiKey);
      // Reload to reflect server sort order rather than prepending optimistically.
      await reload();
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
      toast?.(t("showrooms.toastDeleted", { name: target.name }));
    } catch (err) {
      setActionErrors((current) => ({ ...current, [target.id]: err }));
    } finally {
      setActionId(null);
    }
  }

  const isEmpty = !loading && !error && total === 0 && !statusFilter && !spaceTypeFilter && !q;

  return (
    <section className="admin-list-page">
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
          error={actionId === "new" ? error : null}
          onConfirm={(name) => { setShowCreateDialog(false); createNew(name); }}
          onCancel={() => setShowCreateDialog(false)}
        />
      )}

      {error && actionId !== "new" && <AdminError error={error} />}
      {loading && <p className="admin-muted">{t("showrooms.loading")}</p>}

      {isEmpty && (
        <EmptyState
          icon={Monitor}
          title={t("showrooms.emptyTitle")}
          description={t("showrooms.emptyDesc")}
          action={
            <button
              type="button"
              className="admin-assets-button admin-assets-button--primary"
              onClick={() => setShowCreateDialog(true)}
            >
              <Plus size={14} />
              {t("showrooms.newShowroom")}
            </button>
          }
        />
      )}

      {!isEmpty && (
        <>
          <div className="admin-assets-topbar">
            <label className="admin-assets-toolbar__search">
              <span className="admin-assets-searchbox">
                <Search size={15} />
                <input
                  className="admin-list-search admin-assets-toolbar__search-input"
                  type="search"
                  placeholder={t("showrooms.searchPlaceholder")}
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                />
              </span>
            </label>
            <label className="admin-assets-toolbar__status">
              <span>{t("products.statusLabel")}</span>
              <select className="admin-select" value={statusFilter} onChange={(e) => updateFilter("status", e.target.value)}>
                <option value="">{t("products.allStatuses")}</option>
                {SHOWROOM_STATUS_VALUES.map((value) => (
                  <option key={value} value={value}>{t(`status.${value}`, { ns: "common" })}</option>
                ))}
              </select>
            </label>
            <div className="admin-assets-toolbar__summary" aria-label={t("products.paginationSummaryAriaLabel")}>
              <span>{loading ? "…" : t("pagination.rangeOfTotal", { ns: "common", start: rangeStart, end: rangeEnd, total })}</span>
            </div>
            <CompactPager
              hasPrev={hasPrev}
              hasNext={hasNext}
              disabled={loading}
              onPrev={() => paginate(Math.max(0, offset - PAGE_SIZE))}
              onNext={() => paginate(offset + PAGE_SIZE)}
            />
            <div className="admin-assets-actions">
              <button
                type="button"
                className="admin-assets-button admin-assets-button--primary"
                aria-label={actionId === "new" ? t("products.creating") : t("showrooms.newShowroom")}
                title={actionId === "new" ? t("products.creating") : t("showrooms.newShowroom")}
                disabled={actionId === "new"}
                onClick={() => setShowCreateDialog(true)}
              >
                <Plus size={14} />
                <span className="admin-assets-button__label">{actionId === "new" ? t("products.creating") : t("showrooms.newShowroom")}</span>
              </button>
            </div>
          </div>

          <section className="admin-assets-filters" aria-label={t("showrooms.filtersAriaLabel")}>
            <div className="admin-assets-filters__header">
              <strong><Filter size={14} /> {t("products.filtersHeading")}</strong>
              <button
                type="button"
                className="admin-assets-filters__clear"
                disabled={activeFilterCount === 0}
                onClick={clearFilters}
              >
                {t("products.clearFilters")}
              </button>
              <span>{t("products.activeFiltersCount", { count: activeFilterCount })}</span>
            </div>
            <div className="admin-assets-filters__grid">
              <label className="admin-assets-filter-field">
                <span>{t("showrooms.spaceTypeLabel")}</span>
                <select className="admin-select" value={spaceTypeFilter} onChange={(e) => updateFilter("spaceType", e.target.value)}>
                  <option value="">{t("showrooms.allSpaceTypes")}</option>
                  {SHOWROOM_SPACE_TYPE_VALUES.map((value) => (
                    <option key={value} value={value}>{t(`showrooms.spaceType.${value}`)}</option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {!loading && items.length === 0 && (
            <p className="admin-muted">{q.trim() ? t("showrooms.emptySearchMatch") : t("showrooms.emptyFilterMatch")}</p>
          )}
          {items.length > 0 && (
            <DataTable tableClassName="admin-assets-table admin-showrooms-table">
              <thead>
                <tr>
                  <SortableHeader label={t("showrooms.colName")} column="name" sort={sortState} onToggle={toggleSort} />
                  <th>{t("showrooms.colSlug")}</th>
                  <SortableHeader label={t("products.statusLabel")} column="status" sort={sortState} onToggle={toggleSort} />
                  <th>{t("showrooms.colSpaceType")}</th>
                  <th>{t("showrooms.colPlacements")}</th>
                  <SortableHeader label={t("showrooms.colUpdated")} column="updatedAt" sort={sortState} onToggle={toggleSort} />
                  <th>{t("showrooms.colPublic")}</th>
                  <th aria-label={t("actions.actionsColumnLabel", { ns: "common" })} />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const canDelete = ["DRAFT", "ARCHIVED"].includes(item.status);
                  return (
                    <Fragment key={item.id}>
                      <tr className="admin-assets-row">
                        <td className="admin-assets-name-cell">
                          <div className="admin-assets-name-block">
                            <strong>{item.name}</strong>
                            <small>{item.id}</small>
                          </div>
                        </td>
                        <td><code>{item.slug ?? <span className="admin-muted">—</span>}</code></td>
                        <td><StatusBadge status={item.status} /></td>
                        <td><span className="admin-assets-data-pill">{t(`showrooms.spaceType.${item.spaceType}`, { defaultValue: item.spaceType ?? "-" })}</span></td>
                        <td>{item.placements?.length ?? 0}</td>
                        <td><span className="admin-assets-data-pill">{formatDate(item.updatedAt)}</span></td>
                        <td>
                          {item.status === "PUBLISHED" ? (
                            <a href={`/showrooms/${encodeURIComponent(item.slug || item.id)}`} target="_blank" rel="noreferrer">{t("showrooms.open")}</a>
                          ) : (
                            <span className="admin-muted">{t("showrooms.notPublic")}</span>
                          )}
                        </td>
                        <td className="admin-row-actions--icon">
                          <div className="admin-row-actions admin-row-actions--icon">
                          <button
                            type="button"
                            className="admin-assets-button admin-assets-button--primary admin-assets-button--icon"
                            aria-label={t("showrooms.editShowroom")}
                            title={t("showrooms.editShowroom")}
                            onClick={() => onNavigate(`/admin/showrooms/${encodeURIComponent(item.id)}/edit`)}
                          >
                            <Pencil size={14} />
                          </button>
                          <ActionMenu
                            items={[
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
                            ]}
                          />
                          </div>
                        </td>
                      </tr>
                      {actionErrors[item.id] && (
                        <tr className="admin-assets-row">
                          <td colSpan={8} style={{ padding: "0.25rem 0.75rem 0.5rem" }}>
                            <AdminError error={actionErrors[item.id]} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </DataTable>
          )}
        </>
      )}
    </section>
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
