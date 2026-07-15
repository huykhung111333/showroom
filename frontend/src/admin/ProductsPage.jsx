import { Fragment, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Archive, EyeOff, Globe2, Package, Pencil, Plus, Search, Wand2 } from "lucide-react";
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
import { PageHeader } from "./primitives/PageHeader.jsx";
import { parseListParams, buildListUrl } from "./adminListUrlParams.js";
import {
  archiveProduct,
  createProductDraft,
  loadAdminProductsPage,
  publishProduct,
  unpublishProduct,
} from "./adminApi";

const PRODUCT_STATUS_VALUES = ["DRAFT", "PUBLISHED", "ARCHIVED"];
const PRODUCT_PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

export function ProductListPage({ adminApiKey, search, onNavigate }) {
  const { t } = useTranslation("admin");
  const { status: statusFilter, q, sort, order, offset } = parseListParams(search);
  const [queryInput, setQueryInput] = useState(q);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loadedKey, setLoadedKey] = useState(null);
  const [error, setError] = useState(null);
  const [actionId, setActionId] = useState(null);
  const [productErrors, setProductErrors] = useState({});
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const toast = useToast();
  const loading = loadedKey !== search;

  // Keep the visible search box in sync when the URL changes from elsewhere
  // (back/forward navigation, a shared link) rather than only from typing.
  useEffect(() => {
    setQueryInput(q);
  }, [q]);

  // Debounce the search box before it becomes a URL/server round-trip —
  // every other filter navigates immediately since it's a discrete choice
  // (select/sort click), not a keystroke stream.
  useEffect(() => {
    if (queryInput === q) return undefined;
    const timer = setTimeout(() => {
      onNavigate(buildListUrl("/admin/products", search, { q: queryInput }));
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when the debounced value or the URL's own q changes
  }, [queryInput, q]);

  useEffect(() => {
    const controller = new AbortController();
    loadAdminProductsPage(adminApiKey, {
      limit: PRODUCT_PAGE_SIZE,
      offset,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(q ? { q } : {}),
      ...(sort ? { sort, order } : {}),
      signal: controller.signal,
    })
      .then(({ data, total: totalCount }) => {
        setItems(data);
        setTotal(totalCount);
        setLoadedKey(search);
        setError(null);
        setProductErrors({});
      })
      .catch((err) => {
        if (err.name !== "AbortError") { setError(err); setLoadedKey(search); }
      });
    return () => controller.abort();
  }, [adminApiKey, search, offset, statusFilter, q, sort, order]);

  function updateStatusFilter(value) {
    onNavigate(buildListUrl("/admin/products", search, { status: value }));
  }

  function toggleSort(column) {
    const next = sort !== column ? "asc" : order === "asc" ? "desc" : null;
    onNavigate(buildListUrl("/admin/products", search, next ? { sort: column, order: next } : { sort: "", order: "" }));
  }

  function paginate(newOffset) {
    onNavigate(buildListUrl("/admin/products", search, { offset: newOffset > 0 ? String(newOffset) : "" }));
  }

  const hasPrev = offset > 0;
  const hasNext = offset + PRODUCT_PAGE_SIZE < total;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + items.length, total);
  const sortState = { key: sort || null, direction: order };

  async function lifecycle(product, action) {
    setActionId(product.id);
    setProductErrors((current) => ({ ...current, [product.id]: null }));
    try {
      const updated = await { publish: publishProduct, unpublish: unpublishProduct, archive: archiveProduct }[action](product.id, adminApiKey);
      setItems((current) => current.map((item) => item.id === updated.id ? { ...item, status: updated.status, publishedAt: updated.publishedAt } : item));
      toast?.(t(`products.lifecycleToast.${action}`, { name: product.name }));
    } catch (err) {
      setProductErrors((current) => ({ ...current, [product.id]: err }));
    } finally {
      setActionId(null);
    }
  }

  async function confirmArchive() {
    if (!archiveTarget) return;
    const target = archiveTarget;
    setArchiveTarget(null);
    await lifecycle(target, "archive");
  }

  async function handleCreateDraft(name) {
    setActionId("new");
    setError(null);
    try {
      const created = await createProductDraft(name.trim(), adminApiKey);
      onNavigate(`/admin/products/${encodeURIComponent(created.id)}/editor`);
    } catch (err) {
      setError(err);
      setActionId(null);
    }
  }

  return (
    <section className="admin-list-page">
      {archiveTarget && (
        <ConfirmDialog
          title={t("products.archiveDialogTitle")}
          description={t("products.archiveDialogDesc", { name: archiveTarget.name })}
          confirmLabel={t("products.archiveConfirm")}
          confirmVariant="danger"
          onConfirm={confirmArchive}
          onCancel={() => setArchiveTarget(null)}
        />
      )}
      {showCreateDialog && (
        <CreateProductDialog
          creating={actionId === "new"}
          error={actionId === "new" ? error : null}
          onConfirm={(name) => { setShowCreateDialog(false); handleCreateDraft(name); }}
          onCancel={() => setShowCreateDialog(false)}
        />
      )}

      {/* No title here — the shell topbar already renders the single admin <h1>
          ("Products") for this route; PageHeader supplies only the primary action. */}
      <PageHeader
        actions={
          <button
            type="button"
            className="admin-assets-button admin-assets-button--primary"
            aria-label={actionId === "new" ? t("products.creating") : t("products.createProductDraft")}
            title={actionId === "new" ? t("products.creating") : t("products.createProductDraft")}
            disabled={actionId === "new"}
            onClick={() => setShowCreateDialog(true)}
          >
            <Plus size={14} />
            <span className="admin-assets-button__label">{actionId === "new" ? t("products.creating") : t("products.createProductDraft")}</span>
          </button>
        }
      />

      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {loading && <p className="admin-muted">{t("products.loading")}</p>}
      {!loading && error && !showCreateDialog && <AdminError error={error} />}

      {!loading && !error && (
        <>
          <div className="admin-assets-topbar">
            <label className="admin-assets-toolbar__search">
              <span className="admin-assets-searchbox">
                <Search size={15} />
                <input
                  className="admin-list-search admin-assets-toolbar__search-input"
                  type="search"
                  placeholder={t("products.searchPlaceholder")}
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                />
              </span>
            </label>
            <div className="admin-assets-toolbar__summary" aria-label={t("products.paginationSummaryAriaLabel")}>
              <span>{t("pagination.rangeOfTotal", { ns: "common", start: rangeStart, end: rangeEnd, total })}</span>
            </div>
            <CompactPager
              hasPrev={hasPrev}
              hasNext={hasNext}
              onPrev={() => paginate(Math.max(0, offset - PRODUCT_PAGE_SIZE))}
              onNext={() => paginate(offset + PRODUCT_PAGE_SIZE)}
            />
            <label className="admin-assets-filter-field">
              <span>{t("products.statusLabel")}</span>
              <select className="admin-select" value={statusFilter} onChange={(event) => updateStatusFilter(event.target.value)}>
                <option value="">{t("products.allStatuses")}</option>
                {PRODUCT_STATUS_VALUES.map((value) => (
                  <option key={value} value={value}>{t(`status.${value}`, { ns: "common" })}</option>
                ))}
              </select>
            </label>
          </div>

          {items.length === 0 && total === 0 && (
            <EmptyState
              icon={Package}
              title={t("products.emptyNoProducts")}
              action={
                <button
                  type="button"
                  className="admin-assets-button admin-assets-button--primary"
                  disabled={actionId === "new"}
                  onClick={() => setShowCreateDialog(true)}
                >
                  <Plus size={14} />
                  {t("products.createProductDraft")}
                </button>
              }
            />
          )}
          {items.length > 0 && (
            <DataTable tableClassName="admin-assets-table">
              <thead>
                <tr>
                  <th>{t("products.colPreview")}</th>
                  <SortableHeader label={t("products.colName")} column="name" sort={sortState} onToggle={toggleSort} />
                  <th>{t("products.colId")}</th>
                  <SortableHeader label={t("products.colStatus")} column="status" sort={sortState} onToggle={toggleSort} />
                  <th>{t("products.colModel")}</th>
                  <th>{t("products.colShowroom")}</th>
                  <th aria-label={t("actions.actionsColumnLabel", { ns: "common" })} />
                </tr>
              </thead>
              <tbody>
                {items.map((product) => (
                  <Fragment key={product.id}>
                    <tr className="admin-assets-row">
                      <td className="admin-assets-image-cell"><ProductPreview product={product} /></td>
                      <td className="admin-assets-name-cell">
                        <div className="admin-assets-name-block">
                          <strong>{product.name}</strong>
                          <small>{product.id}</small>
                        </div>
                      </td>
                      <td><code>{product.id}</code></td>
                      <td><StatusBadge status={product.status} /></td>
                      <td><ProductModelBadge product={product} /></td>
                      <td>{product.status === "PUBLISHED" ? <a href={`/showroom/${encodeURIComponent(product.id)}`} target="_blank" rel="noreferrer">{t("products.openShowroom")}</a> : <span className="admin-muted">{t("products.notPublic")}</span>}</td>
                      <td className="admin-row-actions admin-row-actions--icon">
                        <button
                          type="button"
                          className="admin-assets-button admin-assets-button--primary admin-assets-button--icon"
                          aria-label={t("products.openVisualEditor")}
                          title={t("products.openVisualEditor")}
                          onClick={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/editor`)}
                        >
                          <Wand2 size={14} />
                        </button>
                        <ActionMenu
                          items={[
                            {
                              key: "edit",
                              label: t("products.editProductFields"),
                              icon: Pencil,
                              onSelect: () => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/edit`),
                            },
                            product.status !== "PUBLISHED"
                              ? {
                                  key: "publish",
                                  label: actionId === product.id ? t("products.publishingProduct") : t("products.publishProduct"),
                                  icon: Globe2,
                                  disabled: actionId === product.id,
                                  onSelect: () => lifecycle(product, "publish"),
                                }
                              : {
                                  key: "unpublish",
                                  label: actionId === product.id ? t("products.unpublishingProduct") : t("products.unpublishProduct"),
                                  icon: EyeOff,
                                  disabled: actionId === product.id,
                                  onSelect: () => lifecycle(product, "unpublish"),
                                },
                            ...(product.status !== "ARCHIVED"
                              ? [{
                                  key: "archive",
                                  label: t("products.archiveProduct"),
                                  icon: Archive,
                                  danger: true,
                                  disabled: actionId === product.id,
                                  onSelect: () => setArchiveTarget(product),
                                }]
                              : []),
                          ]}
                        />
                      </td>
                    </tr>
                    {productErrors[product.id] && (
                      <tr className="admin-assets-row">
                        <td colSpan={7} style={{ padding: "0.25rem 0.75rem 0.5rem" }}>
                          <AdminError error={productErrors[product.id]} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </DataTable>
          )}
        </>
      )}
    </section>
  );
}

function ProductPreview({ product }) {
  const { t } = useTranslation("admin");
  if (product.thumbnailUrl) {
    return (
      <div className="admin-assets-preview admin-assets-preview--ready">
        <img className="admin-assets-image-thumb" src={product.thumbnailUrl} alt="" loading="lazy" />
      </div>
    );
  }
  return (
    <div className="admin-assets-preview admin-assets-preview--empty">
      <div className="admin-assets-preview__empty" role="status" aria-label={t("products.noImage")}>
        <Package size={16} />
        <span>{t("products.noImage")}</span>
      </div>
    </div>
  );
}

function ProductModelBadge({ product }) {
  const { t } = useTranslation("admin");
  if (product.modelAsset) return <StatusBadge status={product.modelAsset.status} />;
  if (product.modelKey || product.modelUrl) return <span className="admin-badge badge--draft">{t("products.legacy")}</span>;
  return <span className="admin-muted">{t("products.unlinked")}</span>;
}

function CreateProductDialog({ creating, error, onConfirm, onCancel }) {
  const { t } = useTranslation("admin");
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const inputRef = useRef(null);

  function handleSubmit(event) {
    event.preventDefault();
    if (!trimmed || creating) return;
    onConfirm(trimmed);
  }

  return (
    <Modal
      title={t("products.createDraftDialogTitle")}
      size="sm"
      onClose={onCancel}
      dismissable={!creating}
      initialFocusRef={inputRef}
    >
      <p className="admin-dialog-desc">{t("products.createDraftDialogDesc")}</p>
      <form onSubmit={handleSubmit}>
        <FormField label={t("products.productNameLabel")}>
          <input
            ref={inputRef}
            type="text"
            value={name}
            placeholder={t("products.productNamePlaceholder")}
            onChange={(e) => setName(e.target.value)}
          />
        </FormField>
        {error && <AdminError error={error} />}
        <div className="admin-dialog-actions">
          <button type="button" onClick={onCancel} disabled={creating}>{t("actions.cancel", { ns: "common" })}</button>
          <button type="submit" disabled={!trimmed || creating}>
            {creating ? t("products.creating") : t("products.createDraft")}
          </button>
        </div>
      </form>
    </Modal>
  );
}
