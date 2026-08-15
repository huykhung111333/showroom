import { Fragment, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Archive, ExternalLink, EyeOff, Globe2, LayoutGrid, List, LoaderCircle, Package, Pencil, Plus, Search, Wand2 } from "lucide-react";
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
import { parseListParams, buildListUrl } from "./adminListUrlParams.js";
import {
  archiveProduct,
  createProductDraft,
  loadAdminProductsPage,
  patchProductDraft,
  publishProduct,
  unpublishProduct,
} from "./adminApi";

const PRODUCT_STATUS_VALUES = ["DRAFT", "PUBLISHED", "ARCHIVED"];
const PRODUCT_PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;
const PRODUCT_VIEW_MODE_STORAGE_KEY = "showroom.admin.products.viewMode";

function readProductViewMode() {
  if (typeof window === "undefined") return "table";
  try {
    return window.localStorage.getItem(PRODUCT_VIEW_MODE_STORAGE_KEY) === "cards" ? "cards" : "table";
  } catch {
    return "table";
  }
}

export function ProductListPage({ adminApiKey, search, onNavigate }) {
  const { t } = useTranslation("admin");
  const { status: statusFilter, q, sort, order, offset } = parseListParams(search);
  const [queryInput, setQueryInput] = useState(q);
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loadedKey, setLoadedKey] = useState(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [hasLoadedResponse, setHasLoadedResponse] = useState(false);
  const [error, setError] = useState(null);
  const [actionId, setActionId] = useState(null);
  const [productErrors, setProductErrors] = useState({});
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [quickEditTarget, setQuickEditTarget] = useState(null);
  const [quickEditState, setQuickEditState] = useState({ saving: false, error: null });
  const [viewMode, setViewMode] = useState(readProductViewMode);
  const toast = useToast();
  const requestKey = `${search}:${reloadNonce}`;
  const loading = loadedKey !== requestKey;
  const initialLoading = loading && !hasLoadedResponse;
  const refreshing = loading && hasLoadedResponse;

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
  }, [onNavigate, q, queryInput, search]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setError(null);
    loadAdminProductsPage(adminApiKey, {
      limit: PRODUCT_PAGE_SIZE,
      offset,
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(q ? { q } : {}),
      ...(sort ? { sort, order } : {}),
      signal: controller.signal,
    })
      .then(({ data, total: totalCount }) => {
        if (!active) return;
        setItems(data);
        setTotal(totalCount);
        setLoadedKey(requestKey);
        setHasLoadedResponse(true);
        setError(null);
        setProductErrors({});
      })
      .catch((err) => {
        if (active && err.name !== "AbortError") { setError(err); setLoadedKey(requestKey); }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [adminApiKey, search, requestKey, offset, statusFilter, q, sort, order]);

  function retryProducts() {
    setReloadNonce((current) => current + 1);
  }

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

  function updateViewMode(nextViewMode) {
    setViewMode(nextViewMode);
    try {
      window.localStorage.setItem(PRODUCT_VIEW_MODE_STORAGE_KEY, nextViewMode);
    } catch {
      // Preference storage is optional; the selected view still works for this session.
    }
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

  async function saveQuickEdit({ name, description }) {
    if (!quickEditTarget) return;
    setQuickEditState({ saving: true, error: null });
    try {
      const saved = await patchProductDraft(
        quickEditTarget.id,
        { name: name.trim(), description: description.trim() },
        adminApiKey,
        { baseRevision: quickEditTarget.draftRevision },
      );
      setItems((current) => current.map((item) => item.id === quickEditTarget.id
        ? {
            ...item,
            name: name.trim(),
            description: description.trim(),
            updatedAt: saved.updatedAt ?? item.updatedAt,
            draftRevision: saved.revision ?? item.draftRevision,
          }
        : item));
      setQuickEditTarget(null);
      setQuickEditState({ saving: false, error: null });
      toast?.(t("products.quickEditSaved", { name: name.trim() }));
    } catch (error) {
      setQuickEditState({ saving: false, error });
    }
  }

  function productActionItems(product) {
    return [
      ...(product.status === "PUBLISHED"
        ? [{
            key: "public-view",
            label: t("products.openPublicView"),
            icon: ExternalLink,
            onSelect: () => window.open(`/showroom/${encodeURIComponent(product.id)}`, "_blank", "noopener,noreferrer"),
          }]
        : []),
      // Legacy products without a draft have no revision to protect this
      // compact mutation. They remain editable through the full editor, which
      // can load/create and reconcile the complete draft safely.
      ...(product.canWrite && product.draftRevision != null ? [{
          key: "quick-edit",
          label: t("products.quickEditProduct"),
          icon: Pencil,
          onSelect: () => { setQuickEditTarget(product); setQuickEditState({ saving: false, error: null }); },
        }] : []),
      product.status !== "PUBLISHED" && product.canPublish
        ? {
            key: "publish",
            label: actionId === product.id ? t("products.publishingProduct") : t("products.publishProduct"),
            icon: Globe2,
            disabled: actionId === product.id,
            onSelect: () => lifecycle(product, "publish"),
          }
        : product.status === "PUBLISHED" && product.canWrite ? {
            key: "unpublish",
            label: actionId === product.id ? t("products.unpublishingProduct") : t("products.unpublishProduct"),
            icon: EyeOff,
            disabled: actionId === product.id,
            onSelect: () => lifecycle(product, "unpublish"),
          } : null,
      ...(product.status !== "ARCHIVED" && product.canWrite
        ? [{
            key: "archive",
            label: t("products.archiveProduct"),
            icon: Archive,
            danger: true,
            disabled: actionId === product.id,
            onSelect: () => setArchiveTarget(product),
          }]
        : []),
    ].filter(Boolean);
  }

  return (
    <section className="admin-list-page admin-products-list" aria-busy={loading}>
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
      {quickEditTarget && (
        <QuickEditProductDialog
          product={quickEditTarget}
          saving={quickEditState.saving}
          error={quickEditState.error}
          onSave={saveQuickEdit}
          onCancel={() => { setQuickEditTarget(null); setQuickEditState({ saving: false, error: null }); }}
        />
      )}

      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {!initialLoading && error && !showCreateDialog && (
        <div className="admin-products-list-error">
          <AdminError error={error} />
          <button type="button" className="admin-assets-button" onClick={retryProducts} disabled={loading}>
            {loading ? t("products.retrying") : t("products.retry")}
          </button>
        </div>
      )}

      <div className="admin-products-workspace">
        <div className="admin-assets-topbar admin-products-toolbar" role="region" aria-label={t("products.filtersAriaLabel")}>
          <label className="admin-assets-toolbar__search">
            <span className="admin-assets-searchbox">
              <Search size={15} />
              <input
                className="admin-list-search admin-assets-toolbar__search-input"
                type="search"
                aria-label={t("products.searchLabel")}
                placeholder={t("products.searchPlaceholder")}
                value={queryInput}
                onChange={(event) => setQueryInput(event.target.value)}
              />
            </span>
          </label>
          <label className="admin-assets-toolbar__status">
            <span>{t("products.statusLabel")}</span>
            <select className="admin-select" value={statusFilter} onChange={(event) => updateStatusFilter(event.target.value)}>
              <option value="">{t("products.allStatuses")}</option>
              {PRODUCT_STATUS_VALUES.map((value) => (
                <option key={value} value={value}>{t(`status.${value}`, { ns: "common" })}</option>
              ))}
            </select>
          </label>
          <div className="admin-assets-actions">
            <div className="admin-products-view-switcher" role="group" aria-label={t("products.viewModeAriaLabel")}>
              <button
                type="button"
                className={`admin-products-view-switcher__button${viewMode === "table" ? " is-active" : ""}`}
                aria-label={t("products.tableView")}
                title={t("products.tableView")}
                aria-pressed={viewMode === "table"}
                onClick={() => updateViewMode("table")}
              >
                <List size={15} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={`admin-products-view-switcher__button${viewMode === "cards" ? " is-active" : ""}`}
                aria-label={t("products.cardView")}
                title={t("products.cardView")}
                aria-pressed={viewMode === "cards"}
                onClick={() => updateViewMode("cards")}
              >
                <LayoutGrid size={15} aria-hidden="true" />
              </button>
            </div>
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
          </div>
        </div>

        {initialLoading && <span className="sr-only" role="status">{t("products.loading")}</span>}

        {hasLoadedResponse && items.length === 0 && total === 0 && (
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

        {(initialLoading || items.length > 0) && (
          <div className="admin-products-results">
            {viewMode === "cards" ? (
              <ProductCardGrid
                products={items}
                initialLoading={initialLoading}
                productErrors={productErrors}
                onOpenEditor={(product) => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/editor`)}
                productActionItems={productActionItems}
              />
            ) : (
            <DataTable tableClassName="admin-assets-table admin-products-table">
              <colgroup>
                <col className="admin-products-table__preview" />
                <col className="admin-products-table__name" />
                <col className="admin-products-table__model" />
                <col className="admin-products-table__status" />
                <col className="admin-products-table__updated" />
                <col className="admin-products-table__actions" />
              </colgroup>
              <thead>
                <tr>
                  <th><span className="admin-products-table__header-label">{t("products.colPreview")}</span></th>
                  <SortableHeader label={t("products.colName")} column="name" sort={sortState} onToggle={toggleSort} />
                  <th><span className="admin-products-table__header-label">{t("products.colModelAsset")}</span></th>
                  <SortableHeader label={t("products.colStatus")} column="status" sort={sortState} onToggle={toggleSort} />
                  <SortableHeader label={t("products.colUpdated")} column="updatedAt" sort={sortState} onToggle={toggleSort} />
                  <th className="admin-products-table__actions-header">
                    <span className="admin-products-table__header-label">{t("actions.actionsColumnLabel", { ns: "common" })}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {initialLoading && <ProductTableLoadingRows rows={8} />}
                {!initialLoading && items.map((product) => (
                  <Fragment key={product.id}>
                    <tr className="admin-assets-row">
                      <td className="admin-assets-image-cell"><ProductPreview product={product} /></td>
                      <td className="admin-assets-name-cell">
                        <div className="admin-assets-name-block">
                          <strong>{product.name}</strong>
                        </div>
                      </td>
                      <td><ProductModelReference product={product} /></td>
                      <td><ProductState product={product} /></td>
                      <td><ProductUpdatedAt product={product} /></td>
                      <td className="admin-row-actions--icon">
                        <ProductActions
                          product={product}
                          actionItems={productActionItems(product)}
                          onOpenEditor={() => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/editor`)}
                        />
                      </td>
                    </tr>
                    {productErrors[product.id] && (
                      <tr className="admin-assets-row admin-products-row-error">
                        <td colSpan={6}>
                          <AdminError error={productErrors[product.id]} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </DataTable>
            )}
            <div className="admin-products-footer" aria-label={t("products.paginationSummaryAriaLabel")}>
              <div className="admin-assets-toolbar__summary">
                <span>{initialLoading ? t("products.loading") : t("pagination.rangeOfTotal", { ns: "common", start: rangeStart, end: rangeEnd, total })}</span>
              </div>
              <span
                className={`admin-products-refreshing${refreshing ? " admin-products-refreshing--visible" : ""}`}
                role={refreshing ? "status" : undefined}
                aria-hidden={!refreshing}
              >
                <LoaderCircle className="admin-products-refreshing__icon" size={13} aria-hidden="true" />
                <span>{t("products.refreshing")}</span>
              </span>
              <CompactPager
                hasPrev={hasPrev}
                hasNext={hasNext}
                onPrev={() => paginate(Math.max(0, offset - PRODUCT_PAGE_SIZE))}
                onNext={() => paginate(offset + PRODUCT_PAGE_SIZE)}
              />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function ProductTableLoadingRows({ rows }) {
  return Array.from({ length: rows }, (_, index) => (
    <tr className="admin-products-table__loading-row" key={index} aria-hidden="true">
      <td><span className="admin-products-table__loading-preview skeleton" /></td>
      <td><span className="admin-products-table__loading-name skeleton" /></td>
      <td><span className="admin-products-table__loading-model skeleton" /></td>
      <td><span className="admin-products-table__loading-status skeleton" /></td>
      <td><span className="admin-products-table__loading-updated skeleton" /></td>
      <td><span className="admin-products-table__loading-action skeleton" /></td>
    </tr>
  ));
}

function ProductCardGrid({ products, initialLoading, productErrors, onOpenEditor, productActionItems }) {
  const { t } = useTranslation("admin");

  return (
    <div className="admin-product-card-grid" role="list" aria-label={t("products.cardsAriaLabel")}>
      {initialLoading && <ProductCardLoadingGrid cards={6} />}
      {!initialLoading && products.map((product) => (
        <div className="admin-product-card-grid__item" key={product.id} role="listitem">
          <article className="admin-product-card">
            <div className="admin-product-card__preview"><ProductPreview product={product} graphical /></div>
            <div className="admin-product-card__body">
              <div className="admin-product-card__heading">
                <h2>{product.name}</h2>
                <ProductState product={product} />
              </div>
              <p className={`admin-product-card__description${product.description ? "" : " admin-product-card__description--empty"}`}>
                {product.description || t("products.cardDescriptionEmpty")}
              </p>
              <dl className="admin-product-card__details">
                <div>
                  <dt>{t("products.colModelAsset")}</dt>
                  <dd><ProductModelReference product={product} /></dd>
                </div>
                <div>
                  <dt>{t("products.colUpdated")}</dt>
                  <dd><ProductUpdatedAt product={product} /></dd>
                </div>
              </dl>
            </div>
            <footer className="admin-product-card__actions">
              <ProductActions
                product={product}
                actionItems={productActionItems(product)}
                onOpenEditor={() => onOpenEditor(product)}
              />
            </footer>
          </article>
          {productErrors[product.id] && <AdminError error={productErrors[product.id]} />}
        </div>
      ))}
    </div>
  );
}

function ProductCardLoadingGrid({ cards }) {
  return Array.from({ length: cards }, (_, index) => (
    <article className="admin-product-card admin-product-card--loading" key={index} aria-hidden="true">
      <span className="admin-product-card__loading-preview skeleton" />
      <div className="admin-product-card__body">
        <span className="admin-product-card__loading-title skeleton" />
        <span className="admin-product-card__loading-description skeleton" />
        <span className="admin-product-card__loading-description admin-product-card__loading-description--short skeleton" />
        <span className="admin-product-card__loading-meta skeleton" />
      </div>
      <span className="admin-product-card__loading-action skeleton" />
    </article>
  ));
}

function ProductActions({ product, actionItems, onOpenEditor }) {
  const { t } = useTranslation("admin");

  return (
    <div className="admin-row-actions admin-row-actions--icon">
      <button
        type="button"
        className="admin-assets-button admin-assets-button--primary admin-products-visual-editor"
        aria-label={t("products.openVisualEditor")}
        title={t("products.openVisualEditor")}
        onClick={onOpenEditor}
      >
        <Wand2 size={14} aria-hidden="true" />
        <span>{t("products.visualEditorShort")}</span>
      </button>
      <ActionMenu label={t("products.moreProductActions", { name: product.name })} items={actionItems} />
    </div>
  );
}

function ProductPreview({ product, graphical = false }) {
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
      <div className="admin-assets-preview__empty" role="img" aria-label={t("products.noImage")} title={t("products.noImage")}>
        {graphical ? <ProductPreviewArt /> : <Package size={16} />}
      </div>
    </div>
  );
}

function ProductPreviewArt() {
  return (
    <div className="admin-product-preview-art" aria-hidden="true">
      <span className="admin-product-preview-art__halo" />
      <span className="admin-product-preview-art__panel" />
      <span className="admin-product-preview-art__base" />
      <Package className="admin-product-preview-art__icon" size={34} />
    </div>
  );
}

function ProductState({ product }) {
  return (
    <div className="admin-products-state">
      <StatusBadge status={product.status} />
    </div>
  );
}

function ProductModelReference({ product }) {
  const { t } = useTranslation("admin");
  const modelKey = product.modelAsset?.key ?? product.modelKey;
  const modelState = product.modelAsset
    ? t(`status.${product.modelAsset.status}`, { ns: "common", defaultValue: product.modelAsset.status })
    : product.modelKey || product.modelUrl
      ? t("products.legacy")
      : t("products.unlinked");
  const filename = modelKey ? String(modelKey).split("/").pop() : null;

  return (
    <div className="admin-products-model-reference" title={modelKey ?? undefined}>
      <span className="admin-products-model-reference__name">{filename ?? modelState}</span>
      {filename && <span className="admin-products-model-reference__state">{modelState}</span>}
    </div>
  );
}

function ProductUpdatedAt({ product }) {
  const { t, i18n } = useTranslation("admin");
  const timestamp = product.updatedAt ?? product.createdAt;
  if (!timestamp || Number.isNaN(new Date(timestamp).getTime())) return <span className="admin-muted">—</span>;
  const locale = i18n.language?.startsWith("vi") ? "vi-VN" : "en-US";
  const formatted = new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(timestamp));
  return <time className="admin-products-updated-at" dateTime={timestamp} title={t("products.colUpdated")}>{formatted}</time>;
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

function QuickEditProductDialog({ product, saving, error, onSave, onCancel }) {
  const { t } = useTranslation("admin");
  const [name, setName] = useState(product.name);
  const [description, setDescription] = useState(product.description ?? "");
  const nameRef = useRef(null);
  const trimmedName = name.trim();

  function handleSubmit(event) {
    event.preventDefault();
    if (!trimmedName || saving) return;
    onSave({ name, description });
  }

  return (
    <Modal
      title={t("products.quickEditTitle", { name: product.name })}
      size="sm"
      onClose={onCancel}
      dismissable={!saving}
      initialFocusRef={nameRef}
    >
      <p className="admin-dialog-desc">{t("products.quickEditDescription")}</p>
      <form onSubmit={handleSubmit}>
        <FormField label={t("products.productNameLabel")}>
          <input ref={nameRef} type="text" value={name} onChange={(event) => setName(event.target.value)} />
        </FormField>
        <FormField label={t("products.quickEditDescriptionLabel")}>
          <textarea rows={5} value={description} onChange={(event) => setDescription(event.target.value)} />
        </FormField>
        {error && <AdminError error={error} />}
        <div className="admin-dialog-actions">
          <button type="button" onClick={onCancel} disabled={saving}>{t("actions.cancel", { ns: "common" })}</button>
          <button type="submit" disabled={!trimmedName || saving}>{saving ? t("products.quickEditSaving") : t("products.quickEditSave")}</button>
        </div>
      </form>
    </Modal>
  );
}
