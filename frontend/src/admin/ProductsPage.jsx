import { Fragment, useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Archive, ExternalLink, EyeOff, Filter, Globe2, ImageOff, LayoutGrid, List, LoaderCircle, Package, Pencil, Plus, Search } from "lucide-react";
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
export function ProductListPage({ adminApiKey, cacheScope = null, search, onNavigate }) {
  const { t } = useTranslation("admin");
  const catalog = useCatalogListUrlState({
    path: "/admin/products",
    search,
    onNavigate,
    pageSize: PRODUCT_PAGE_SIZE,
    views: ["table", "cards"],
  });
  const { status: statusFilter, q, sort, order, limit, offset, view: viewMode, search: catalogSearch } = catalog;
  const missingPreview = new URLSearchParams(catalogSearch).get("missingPreview") === "true";
  const [createError, setCreateError] = useState(null);
  const [actionId, setActionId] = useState(null);
  const [productErrors, setProductErrors] = useState({});
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [quickEditTarget, setQuickEditTarget] = useState(null);
  const [quickEditState, setQuickEditState] = useState({ saving: false, error: null });
  const [filtersOpen, setFiltersOpen] = useState(() => Boolean(statusFilter || missingPreview));
  const toast = useToast();
  const loadPage = useCallback(({ signal }) => loadAdminProductsPage(adminApiKey, {
    limit,
    offset,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(missingPreview ? { missingPreview: true } : {}),
    ...(q ? { q } : {}),
    ...(sort ? { sort, order } : {}),
    signal,
  }), [adminApiKey, limit, missingPreview, offset, order, q, sort, statusFilter]);
  const [queryInput, setQueryInput] = useAdminListSearch({ query: q, search: catalogSearch, path: "/admin/products", onNavigate });
  const {
    items,
    total,
    setItems,
    error: listError,
    hasLoadedResponse,
    initialLoading,
    refreshing,
    retry: retryProducts,
    dismissError,
    invalidateCache,
  } = useAdminResourceList({ adminApiKey, cacheScope, list: "products", search: catalogSearch, loadPage });
  const loading = initialLoading || refreshing;
  const hasFatalListError = !initialLoading && listError && !hasLoadedResponse;

  function updateStatusFilter(value) {
    catalog.navigate({ status: value });
  }

  function clearFilters() {
    catalog.navigate({ status: "", missingPreview: "" });
  }

  function setMissingPreviewFilter(enabled) {
    if (enabled) {
      setFiltersOpen(true);
    }

    catalog.navigate({ missingPreview: enabled ? "true" : "" });
  }

  function toggleSort(column) {
    const next = sort !== column ? "asc" : order === "asc" ? "desc" : null;
    catalog.navigate(next ? { sort: column, order: next } : { sort: "", order: "" });
  }

  function paginate(newOffset) {
    catalog.navigate({ offset: newOffset > 0 ? String(newOffset) : "" });
  }

  function updateViewMode(nextViewMode) {
    catalog.navigate({ view: nextViewMode });
  }

  const hasPrev = offset > 0;
  const hasNext = offset + limit < total;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + items.length, total);
  const sortState = { key: sort || null, direction: order };
  const missingPreviewCount = items.filter((product) => !product.thumbnailUrl).length;
  const activeFilterCount = [statusFilter, missingPreview].filter(Boolean).length;
  useCatalogPageBounds({ hasLoadedResponse, total, itemCount: items.length, offset, limit, navigate: catalog.navigate });

  async function lifecycle(product, action) {
    setActionId(product.id);
    setProductErrors((current) => ({ ...current, [product.id]: null }));
    try {
      const updated = await { publish: publishProduct, unpublish: unpublishProduct, archive: archiveProduct }[action](product.id, adminApiKey);
      setItems((current) => current.map((item) => item.id === updated.id ? { ...item, status: updated.status, publishedAt: updated.publishedAt } : item));
      invalidateCache();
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
    setCreateError(null);
    try {
      const created = await createProductDraft(name.trim(), adminApiKey);
      setShowCreateDialog(false);
      onNavigate(`/admin/products/${encodeURIComponent(created.id)}/editor`);
    } catch (err) {
      setCreateError(err);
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
      invalidateCache();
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
    <section className="admin-list-page admin-list-page--viewport admin-products-list" aria-busy={loading}>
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
          error={createError}
          onConfirm={handleCreateDraft}
          onCancel={() => { setShowCreateDialog(false); setCreateError(null); }}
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
      {!hasFatalListError && !initialLoading && listError && (
        <div className="admin-products-list-error">
          <AdminError error={listError} onDismiss={dismissError} />
          <button type="button" className="admin-assets-button" onClick={retryProducts} disabled={loading}>
            {loading ? t("products.retrying") : t("products.retry")}
          </button>
        </div>
      )}

      {hasFatalListError ? (
        <ProductListFailure
          error={listError}
          retrying={loading}
          onRetry={retryProducts}
          retryLabel={loading ? t("products.retrying") : t("products.retry")}
        />
      ) : (
      <AdminListWorkspace
        className="admin-products-workspace"
        filtersOpen={filtersOpen}
        toolbar={
        <CatalogListToolbar label={t("products.filtersAriaLabel")}>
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
          <button
            type="button"
            className={`admin-assets-button admin-list-toolbar__filter-toggle${activeFilterCount > 0 ? " is-active" : ""}`}
            aria-expanded={filtersOpen}
            aria-controls="product-filters"
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <Filter size={14} aria-hidden="true" />
            <span>{t("products.filtersHeading")}</span>
            {activeFilterCount > 0 && <span className="admin-list-toolbar__filter-count">{activeFilterCount}</span>}
          </button>
          <CatalogListContext>
            <strong>{initialLoading ? t("products.loading") : t("products.resultsSummary", { total, start: rangeStart, end: rangeEnd })}</strong>
            {!initialLoading && missingPreviewCount > 0 && (
              <button
                type="button"
                className="admin-list-catalog-context__action admin-products-missing-preview-action"
                aria-label={t("products.filterMissingPreviews")}
                aria-pressed={missingPreview}
                onClick={() => setMissingPreviewFilter(!missingPreview)}
              >
                <ImageOff size={13} aria-hidden="true" />
                <span>{t("products.missingPreviewsInPage", { count: missingPreviewCount })}</span>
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
              <span className="sr-only">{t("products.refreshing")}</span>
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
              label={t("products.viewModeAriaLabel")}
              value={viewMode}
              onChange={updateViewMode}
              modes={[
                { value: "table", label: t("products.tableView"), Icon: List },
                { value: "cards", label: t("products.cardView"), Icon: LayoutGrid },
              ]}
            />
            <button
              type="button"
              className="admin-assets-button admin-assets-button--primary"
              aria-label={actionId === "new" ? t("products.creating") : t("products.createProductDraft")}
              title={actionId === "new" ? t("products.creating") : t("products.createProductDraft")}
              disabled={actionId === "new"}
              onClick={() => { setCreateError(null); setShowCreateDialog(true); }}
            >
              <Plus size={14} />
              <span className="admin-assets-button__label">{actionId === "new" ? t("products.creating") : t("products.createProductDraft")}</span>
            </button>
          </div>
        </CatalogListToolbar>
        }

        filters={(
          <CatalogFilterRow
            id="product-filters"
            className="admin-products-filters"
            label={t("products.filtersHeading")}
            activeCount={activeFilterCount}
            onClear={clearFilters}
            clearLabel={t("products.clearFilters")}
          >
              <label className="admin-assets-filter-field">
                <span>{t("products.statusLabel")}</span>
                <select className="admin-select" value={statusFilter} onChange={(event) => updateStatusFilter(event.target.value)}>
                  <option value="">{t("products.allStatuses")}</option>
                  {PRODUCT_STATUS_VALUES.map((value) => (
                    <option key={value} value={value}>{t(`status.${value}`, { ns: "common" })}</option>
                  ))}
                </select>
              </label>
              <label className="admin-assets-filter-check">
                <input
                  type="checkbox"
                  checked={missingPreview}
                  onChange={(event) => setMissingPreviewFilter(event.target.checked)}
                />
                <span>{t("products.missingPreviewFilter")}</span>
              </label>
          </CatalogFilterRow>
        )}
      >

        {initialLoading && <span className="sr-only" role="status">{t("products.loading")}</span>}

        {hasLoadedResponse && items.length === 0 && total === 0 && !statusFilter && !missingPreview && !q && (
          <EmptyState
            icon={Package}
            title={t("products.emptyNoProducts")}
            action={
              <button
                type="button"
                className="admin-assets-button admin-assets-button--primary"
                disabled={actionId === "new"}
                onClick={() => { setCreateError(null); setShowCreateDialog(true); }}
              >
                <Plus size={14} />
                {t("products.createProductDraft")}
              </button>
            }
          />
        )}

        {hasLoadedResponse && items.length === 0 && total === 0 && (statusFilter || missingPreview || q) && (
          <p className="admin-catalog-empty-match">{q.trim() ? t("products.emptySearchMatch") : t("products.emptyFilterMatch")}</p>
        )}

        {(initialLoading || items.length > 0) && (
          <div className="admin-list-results admin-products-results">
            {viewMode === "cards" ? (
              <ProductCardGrid
                products={items}
                initialLoading={initialLoading}
                productErrors={productErrors}
                onOpenEditor={(product) => onNavigate(`/admin/products/${encodeURIComponent(product.id)}/editor`)}
                productActionItems={productActionItems}
              />
            ) : (
            <CatalogTableFrame tableClassName="admin-assets-table admin-products-table">
              <colgroup>
                <col className="admin-products-table__identity" />
                <col className="admin-products-table__model" />
                <col className="admin-products-table__status" />
                <col className="admin-products-table__updated" />
                <col className="admin-products-table__actions" />
              </colgroup>
              <thead>
                <tr>
                  <SortableHeader label={t("products.colProduct")} column="name" sort={sortState} onToggle={toggleSort} />
                  <th><span className="admin-products-table__header-label">{t("products.colModelAsset")}</span></th>
                  <SortableHeader label={t("products.colStatus")} column="status" sort={sortState} onToggle={toggleSort} />
                  <SortableHeader label={t("products.colUpdated")} column="updatedAt" sort={sortState} onToggle={toggleSort} />
                  <th className="admin-products-table__actions-header">
                    <span className="admin-products-table__header-label">{t("actions.actionsColumnLabel", { ns: "common" })}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {initialLoading && <CatalogTableLoadingRows columns={5} />}
                {!initialLoading && items.map((product) => (
                  <Fragment key={product.id}>
                    <tr className="admin-assets-row">
                      <td className="admin-products-table__identity">
                        <div className="admin-products-table__identity-content">
                          <ProductPreview product={product} />
                          <div className="admin-assets-name-block">
                            <strong>{product.name}</strong>
                          </div>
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
                        <td colSpan={5}>
                          <AdminError error={productErrors[product.id]} />
                        </td>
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
      )}
    </section>
  );
}

function ProductListFailure({ error, retrying, onRetry, retryLabel }) {
  return (
    <div className="admin-list-failure">
      <div className="admin-list-failure__card">
        <AdminError error={error} />
        <div className="admin-list-failure__actions">
          <button type="button" className="admin-assets-button admin-assets-button--primary" onClick={onRetry} disabled={retrying}>
            {retryLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function ProductCardGrid({ products, initialLoading, productErrors, onOpenEditor, productActionItems }) {
  const { t } = useTranslation("admin");

  return (
    <div className="admin-list-card-grid" role="list" aria-label={t("products.cardsAriaLabel")}>
      {initialLoading && <ProductCardLoadingGrid cards={6} />}
      {!initialLoading && products.map((product) => (
        <div className="admin-product-card-grid__item" key={product.id} role="listitem">
          <article className={`admin-list-card${product.thumbnailUrl ? "" : " admin-list-card--missing-preview"}`}>
            <div className={`admin-list-card__preview${product.thumbnailUrl ? "" : " admin-list-card__preview--empty"}`}><ProductPreview product={product} graphical /></div>
            <div className="admin-list-card__content">
              <div className="admin-list-card__header">
                <h2 className="admin-product-card__title">{product.name}</h2>
                <ProductState product={product} />
              </div>
              <p className={`admin-product-card__description${product.description ? "" : " admin-product-card__description--empty"}`}>
                {product.description || t("products.cardDescriptionEmpty")}
              </p>
              <dl className="admin-list-card__details">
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
            <footer className="admin-list-card__actions">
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
    <article className="admin-list-card admin-list-card--loading" key={index} aria-hidden="true">
      <span className="admin-list-card__loading-preview admin-product-card__loading-preview skeleton" />
      <div className="admin-list-card__content">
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
        className="admin-assets-button admin-list-visual-editor"
        aria-label={t("products.openVisualEditor")}
        title={t("products.openVisualEditor")}
        onClick={onOpenEditor}
      >
        <Pencil size={14} aria-hidden="true" />
        <span>{t("products.visualEditorShort")}</span>
      </button>
      <ActionMenu label={t("products.moreProductActions", { name: product.name })} items={actionItems} />
    </div>
  );
}

function ProductPreview({ product, graphical = false }) {
  const { t } = useTranslation("admin");
  const [imageFailed, setImageFailed] = useState(false);
  const hasImage = Boolean(product.thumbnailUrl) && !imageFailed;
  if (hasImage) {
    return (
      <div className="admin-assets-preview admin-assets-preview--ready">
        <img className="admin-assets-image-thumb" src={product.thumbnailUrl} alt="" loading="lazy" onError={() => setImageFailed(true)} />
        <VisualProvenanceBadge visual={product.visual} />
      </div>
    );
  }
  return (
    <div className="admin-assets-preview admin-assets-preview--empty">
      <div className="admin-assets-preview__empty" role="img" aria-label={t("products.noImage")} title={t("products.noImage")}>
        {product.visual?.status === "PENDING" || product.visual?.status === "PROCESSING" ? <LoaderCircle className="admin-visual-provenance__spinner" size={16} /> : graphical ? <ProductPreviewArt /> : <Package size={16} />}
        <VisualProvenanceBadge visual={product.visual} compact={false} />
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
