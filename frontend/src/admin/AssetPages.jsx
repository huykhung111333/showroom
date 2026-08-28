import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowUp,
  CheckCheck,
  Clock3,
  Filter,
  Image as ImageIcon,
  ImageOff,
  Pencil,
  RefreshCcw,
  Search,
  ShieldAlert,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import {
  AdminError,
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
import { CatalogListContext, CatalogListToolbar } from "./primitives/CatalogListToolbar.jsx";
import { CatalogTableFrame, CatalogTableLoadingRows } from "./primitives/CatalogTableFrame.jsx";
import { getAssetPublicAvailabilityState } from "./assetPublicAvailability.js";
import { getAssetDisplayParts } from "./assetListPresentation.js";
import { useAdminListSearch } from "./primitives/useAdminListSearch.js";
import { useAdminResourceList } from "./primitives/useAdminResourceList.js";
import { useCatalogListUrlState } from "./primitives/useCatalogListUrlState.js";
import { useCatalogPageBounds } from "./primitives/useCatalogPageBounds.js";
import {
  attachAssetPreviewImage,
  cancelUpload,
  completeUpload,
  createAsset,
  createUpload,
  loadAdminAsset,
  loadAdminAssetsPage,
  loadUploadCapabilities,
  backfillAssetPreviews,
  regenerateAssetPreview,
  updateAsset,
  uploadAssetFile,
  validateAllAssets,
  validateAsset,
} from "./adminApi";
import {
  buildAssetStorageKey,
  buildManualPreviewKey,
  createShortId,
  detectKindFromExt,
  fileExtension,
  resolveContentType,
} from "./assetUploadHelpers";

const KIND_VALUES = ["MODEL", "HDR", "IMAGE"];

// Matches the real AssetStatus DB enum (backend/prisma/schema.prisma) — the
// pre-rebuild dropdown also listed PROCESSING/FAILED, but those were never
// real values of this column (PROCESSING was a transient client-side-only
// overlay during an in-flight validate action; FAILED belongs to the
// separate previewStatus field). Selecting either always returned zero
// results; dropped as a bug fix, not a feature.
const STATUS_VALUES = ["READY", "PENDING", "INVALID", "MISSING"];

const SIZE_FILTER_VALUES = ["ALL", "EMPTY", "LT_1MB", "GTE_1MB"];

const VALIDATED_FILTER_VALUES = ["ALL", "VALIDATED", "NEVER"];

const ASSET_PAGE_SIZE = 20;

const ASSET_NAME_MAX_LENGTH = 255;
const ASSET_DESCRIPTION_MAX_LENGTH = 500;

function buildAssetRoute(path, listSearch, updates = {}) {
  const params = new URLSearchParams(listSearch);
  for (const [key, value] of Object.entries(updates)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function AssetStatus({ asset }) {
  const { t } = useTranslation("admin");
  if (!asset) return <span className="admin-muted">{t("assets.unlinked")}</span>;
  return <StatusBadge status={asset.status} />;
}

function PublicAvailabilityBadge({ asset }) {
  const { t } = useTranslation("admin");
  const state = getAssetPublicAvailabilityState(asset);
  const errorCode = asset.publicVerificationError?.code;
  return (
    <span
      className={`admin-assets-data-pill admin-assets-public-state admin-assets-public-state--${state.kind}`}
      title={errorCode ? `${t(state.labelKey)} (${errorCode})` : t(state.labelKey)}
    >
      {t(state.labelKey)}
    </span>
  );
}

export function AssetListPage({ adminApiKey, cacheScope, onNavigate, search, routeKind = "assets-list", assetId = null }) {
  const { t } = useTranslation("admin");
  const formatSize = useFormatSize();
  const formatDate = useFormatDate();
  const formatReferenceCount = useFormatReferenceCount();
  const catalog = useCatalogListUrlState({ path: "/admin/assets", search, onNavigate, pageSize: ASSET_PAGE_SIZE });
  const { status: statusFilter, q, sort, order, limit, offset } = catalog;
  const searchParams = new URLSearchParams(catalog.search);
  const kindFilter = searchParams.get("kind") ?? "";
  const sizeFilter = searchParams.get("sizeFilter") ?? "";
  const validatedFilter = searchParams.get("validated") ?? "";
  const [filtersOpen, setFiltersOpen] = useState(() => Boolean(statusFilter || kindFilter || sizeFilter || validatedFilter));
  const [actionId, setActionId] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [referenceDialog, setReferenceDialog] = useState(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [validationProgress, setValidationProgress] = useState(null);
  const toast = useToast();

  // Keep the visible search box in sync when the URL's own q changes from
  // elsewhere (back/forward, a shared link) — adjusted during render per
  // https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes,
  // not in an effect, so it can't cascade an extra render.
  // The full set of current list params, matching the URL — every refresh
  // (initial load, poll, or a post-action reload after validate/delete/
  // backfill) must query with this whole set, not a hand-picked subset, or
  // the table silently shows results for a different query than the URL
  // (and `loading = loadedKey !== search` never notices, since load() always
  // stamps loadedKey with the current `search` regardless of what was asked for).
  const loadPage = useCallback(async ({ signal }) => {
    const params = new URLSearchParams(catalog.search);
    const requestStatus = params.get("status") ?? "";
    const requestKind = params.get("kind") ?? "";
    const requestSizeFilter = params.get("sizeFilter") ?? "";
    const requestValidated = params.get("validated") ?? "";
    const requestQuery = params.get("q") ?? "";
    const requestSort = params.get("sort") ?? "";
    const requestOrder = params.get("order") ?? "";
    const requestOffset = Number(params.get("offset") ?? 0) || 0;
    const response = await loadAdminAssetsPage(adminApiKey, {
      limit,
      offset: requestOffset,
      ...(requestKind ? { kind: requestKind } : {}),
      ...(requestStatus ? { status: requestStatus } : {}),
      ...(requestSizeFilter ? { sizeFilter: requestSizeFilter } : {}),
      ...(requestValidated ? { validated: requestValidated } : {}),
      ...(requestQuery ? { q: requestQuery } : {}),
      ...(requestSort ? { sort: requestSort, order: requestOrder } : {}),
      signal,
    });
    return { ...response, data: response.data.map(withDisplayName) };
  }, [adminApiKey, catalog.search, limit]);
  const {
    items,
    total,
    setItems,
    error,
    hasLoadedResponse,
    initialLoading,
    refreshing,
    retry,
    dismissError,
    refresh,
    invalidateCache,
  } = useAdminResourceList({
    adminApiKey,
    cacheScope,
    list: "assets",
    search: catalog.search,
    loadPage,
  });
  const [queryInput, setQueryInput] = useAdminListSearch({
    query: q,
    search: catalog.search,
    path: "/admin/assets",
    onNavigate,
  });
  useCatalogPageBounds({ hasLoadedResponse, total, itemCount: items.length, offset, limit, navigate: catalog.navigate });

  const previewPollRef = useRef(null);
  useEffect(() => {
    return () => {
      if (previewPollRef.current) clearInterval(previewPollRef.current);
    };
  }, []);

  // Preview generation runs in a background job queue with no push update,
  // so briefly poll the list a few times to pick up PENDING/PROCESSING -> READY
  // transitions without requiring the admin to manually refresh.
  function pollAfterPreviewQueued() {
    if (previewPollRef.current) clearInterval(previewPollRef.current);
    let attempts = 0;
    previewPollRef.current = setInterval(() => {
      attempts += 1;
      void refresh().catch(() => {});
      if (attempts >= 5) {
        clearInterval(previewPollRef.current);
        previewPollRef.current = null;
      }
    }, 4000);
  }

  useEffect(() => {
    const scrollContainer = document.getElementById("admin-main");
    if (!scrollContainer) return undefined;
    function onScroll() {
      setShowBackToTop(scrollContainer.scrollTop > 560);
    }
    onScroll();
    scrollContainer.addEventListener("scroll", onScroll, { passive: true });
    return () => scrollContainer.removeEventListener("scroll", onScroll);
  }, []);

  const isBatchValidating = actionId === "all";
  const showUploadModal = routeKind === "asset-upload";
  const showEditModal = routeKind === "asset-edit" && Boolean(assetId);
  const activeFilterCount = [kindFilter, statusFilter, sizeFilter, validatedFilter].filter(Boolean).length;
  const sortState = { key: sort || null, direction: order };

  function updateFilter(key, value) {
    catalog.navigate({ [key]: value });
  }

  function clearFilters() {
    catalog.navigate({ kind: "", status: "", sizeFilter: "", validated: "" });
  }

  function toggleSort(column) {
    const next = sort !== column ? "asc" : order === "asc" ? "desc" : null;
    catalog.navigate(next ? { sort: column, order: next } : { sort: "", order: "" });
  }

  function paginate(newOffset) {
    catalog.navigate({ offset: newOffset > 0 ? String(newOffset) : "" });
  }

  async function validateOne(asset) {
    setActionId(asset.id);
    setActionError(null);
    setItems((current) => current.map((item) => (item.id === asset.id ? { ...item, status: "PROCESSING" } : item)));
    try {
      const updated = await validateAsset(asset.id, adminApiKey);
      setActionId(null);
      setItems((current) => current.map((item) => (item.id === updated.id ? withDisplayName(updated) : item)));
      invalidateCache();
      toast?.(t("assets.toastValidated", { key: asset.key }));
    } catch (err) {
      setActionId(null);
      setActionError(err);
      setItems((current) => current.map((item) => (item.id === asset.id ? { ...item, status: asset.status } : item)));
    }
  }

  async function validateAll() {
    setActionId("all");
    setActionError(null);
    try {
      const result = await validateAllAssets(adminApiKey, { onProgress: setValidationProgress });
      invalidateCache();
      await refresh();
      setActionId(null);
      toast?.(t("assets.toastValidatedAll", { count: result.processed ?? result.validated?.length ?? 0 }));
    } catch (err) {
      setActionId(null);
      setActionError(err);
    } finally {
      setValidationProgress(null);
    }
  }

  async function generateMissingPreviews() {
    setActionId("preview-backfill");
    setActionError(null);
    try {
      const result = await backfillAssetPreviews({ onlyMissing: true, limit: 50 }, adminApiKey);
      invalidateCache();
      await refresh();
      setActionId(null);
      pollAfterPreviewQueued();
      toast?.(
        result.skippedMissingFingerprint > 0
          ? t("assets.toastQueuedPreviewJobsWithMissingFingerprint", {
              count: result.queued,
              skipped: result.skippedMissingFingerprint,
            })
          : t("assets.toastQueuedPreviewJobs", { count: result.queued }),
      );
    } catch (err) {
      setActionId(null);
      setActionError(err);
    }
  }

  async function regeneratePreview(asset) {
    setActionId(`preview-${asset.id}`);
    setActionError(null);
    try {
      await regenerateAssetPreview(asset.id, adminApiKey);
      invalidateCache();
      await refresh();
      setActionId(null);
      pollAfterPreviewQueued();
      toast?.(t("assets.toastQueuedPreviewRegen", { key: asset.key }));
    } catch (err) {
      setActionId(null);
      setActionError(err);
    }
  }

  function closeModal(message = "") {
    invalidateCache();
    void refresh().catch(() => {});
    onNavigate(buildAssetRoute("/admin/assets", catalog.search, { message }), { replace: true });
  }

  return (
    <section className="admin-list-page admin-list-page--viewport admin-assets-list">
      {referenceDialog && (
        <AssetModalFrame
          title={t("assets.referencedByTitle")}
          description={referenceDialog.assetName}
          dialogClassName="admin-assets-reference-dialog"
          onClose={() => setReferenceDialog(null)}
        >
          <section className="admin-asset-modal-panel">
            <div className="admin-asset-modal-scroll">
              <fieldset className="admin-fieldset">
                <legend>{t("assets.referencesLegend")}</legend>
                <div className="admin-assets-reference-list">
                  {referenceDialog.items.map((item) => (
                    <div key={`${item.type}-${item.id ?? item.name}`} className="admin-assets-reference-item">
                      <strong>{item.type}</strong>
                      <span>{item.name}</span>
                    </div>
                  ))}
                </div>
              </fieldset>
            </div>
          </section>
        </AssetModalFrame>
      )}
      {showUploadModal && <AssetUploadPage adminApiKey={adminApiKey} onNavigate={onNavigate} listSearch={catalog.search} modal onClose={closeModal} />}
      {showEditModal && <AssetEditorPage adminApiKey={adminApiKey} assetId={assetId} search={search} onNavigate={onNavigate} modal onClose={closeModal} />}

      {searchParams.get("message") && !showUploadModal && !showEditModal && <p className="admin-success">{searchParams.get("message")}</p>}

      {isBatchValidating && (
        <div className="admin-batch-progress" role="status" aria-live="polite">
          <div className="admin-batch-progress__head">
            <strong>{t("assets.validatingAllHeading")}</strong>
            <span>{t("assets.validatingAllDesc")}</span>
          </div>
          <div className="admin-batch-progress__bar" aria-hidden="true">
            <span />
          </div>
        </div>
      )}

      {(error || actionError) && (
        <div className="admin-products-list-error">
          <AdminError error={error ?? actionError} onDismiss={error ? dismissError : () => setActionError(null)} />
          {error && <button type="button" className="admin-assets-button" onClick={retry}>{t("retry")}</button>}
        </div>
      )}

      <AdminListWorkspace
        className="admin-assets-workspace"
        filtersOpen={filtersOpen}
        toolbar={(
          <CatalogListToolbar label={t("assets.filtersAriaLabel")}>
            <label className="admin-assets-toolbar__search">
              <span className="admin-assets-searchbox">
                <Search size={15} />
                <input
                  className="admin-list-search admin-assets-toolbar__search-input"
                  type="search"
                  aria-label={t("assets.searchLabel")}
                  placeholder={t("assets.searchPlaceholder")}
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                />
              </span>
            </label>
            <button type="button" className={`admin-assets-button admin-list-toolbar__filter-toggle${activeFilterCount > 0 ? " is-active" : ""}`} aria-expanded={filtersOpen} aria-controls="asset-filters" onClick={() => setFiltersOpen((open) => !open)}>
              <Filter size={14} aria-hidden="true" /><span>{t("products.filtersHeading")}</span>
              {activeFilterCount > 0 && <span className="admin-list-toolbar__filter-count">{activeFilterCount}</span>}
            </button>
            <CatalogListContext>
              <strong>{t("pagination.rangeOfTotal", { ns: "common", start: total === 0 ? 0 : offset + 1, end: Math.min(offset + items.length, total), total })}</strong>
            </CatalogListContext>
            <div className="admin-list-toolbar__pagination">
              <span className={`admin-list-toolbar__refreshing${refreshing ? " admin-list-toolbar__refreshing--visible" : ""}`} aria-hidden={!refreshing}>
                <RefreshCcw className="admin-list-toolbar__refreshing-icon" size={13} aria-hidden="true" />
              </span>
              <CompactPager hasPrev={offset > 0} hasNext={offset + limit < total} onPrev={() => paginate(Math.max(0, offset - limit))} onNext={() => paginate(offset + limit)} />
            </div>
            <div className="admin-assets-actions">
              <button
                type="button"
                className="admin-assets-button"
                aria-label={t("assets.validateAllAriaLabel")}
                title={t("assets.validateAllAriaLabel")}
                disabled={isBatchValidating}
                onClick={validateAll}
              >
                <CheckCheck size={14} />
                <span className="admin-assets-button__label">
                  {isBatchValidating
                    ? `${t("assets.validating")}${validationProgress?.total !== undefined ? ` ${validationProgress.processed}/${validationProgress.total}` : ""}`
                    : t("assets.validateAll")}
                </span>
              </button>
              <ActionMenu
                items={[
                  {
                    key: "generate-previews",
                    label: actionId === "preview-backfill" ? t("assets.queueing") : t("assets.generateMissingPreviews"),
                    icon: RefreshCcw,
                    disabled: isBatchValidating || actionId === "preview-backfill",
                    onSelect: generateMissingPreviews,
                  },
                ]}
              />
              <button
                type="button"
                className="admin-assets-button admin-assets-button--primary"
                aria-label={t("assets.uploadAsset")}
                title={t("assets.uploadAsset")}
                disabled={isBatchValidating}
                onClick={() => onNavigate(buildAssetRoute("/admin/assets/upload", catalog.search))}
              >
                <Upload size={14} />
                <span className="admin-assets-button__label">{t("assets.uploadAsset")}</span>
              </button>
            </div>
          </CatalogListToolbar>
        )}

        filters={filtersOpen ? (
          <CatalogFilterRow id="asset-filters" label={t("products.filtersHeading")} activeCount={activeFilterCount} onClear={clearFilters} clearLabel={t("products.clearFilters")}>
            <label className="admin-assets-filter-field">
              <span>{t("products.statusLabel")}</span>
              <select className="admin-select" value={statusFilter} onChange={(event) => updateFilter("status", event.target.value)}>
                <option value="">{t("products.allStatuses")}</option>
                {STATUS_VALUES.map((value) => <option key={value} value={value}>{t(`status.${value}`, { ns: "common" })}</option>)}
              </select>
            </label>
              <label className="admin-assets-filter-field">
                <span>{t("assets.kindFilterLabel")}</span>
                <select className="admin-select" value={kindFilter} onChange={(event) => updateFilter("kind", event.target.value)}>
                  <option value="">{t("assets.allKinds")}</option>
                  {KIND_VALUES.map((value) => <option key={value} value={value}>{t(`assetKind.${value}`, { ns: "common" })}</option>)}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>{t("assets.sizeFilterLabel")}</span>
                <select className="admin-select" value={sizeFilter} onChange={(event) => updateFilter("sizeFilter", event.target.value)}>
                  {SIZE_FILTER_VALUES.map((value) => (
                    <option key={value} value={value === "ALL" ? "" : value}>
                      {value === "ALL" ? t("assets.sizeFilter.size") : value === "EMPTY" ? t("assets.sizeFilter.empty") : value === "LT_1MB" ? t("assets.sizeFilter.lt1mb") : t("assets.sizeFilter.gte1mb")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>{t("assets.validatedFilterLabel")}</span>
                <select className="admin-select" value={validatedFilter} onChange={(event) => updateFilter("validated", event.target.value)}>
                  {VALIDATED_FILTER_VALUES.map((value) => (
                    <option key={value} value={value === "ALL" ? "" : value}>
                      {value === "ALL" ? t("assets.validatedFilter.all") : value === "NEVER" ? t("assets.validatedFilter.never") : t("assets.validatedFilter.validated")}
                    </option>
                  ))}
                </select>
              </label>
          </CatalogFilterRow>
        ) : null}
      >
        <div className="admin-list-results admin-assets-results">

          {!initialLoading && !error && items.length === 0 && (
            <EmptyState icon={ImageOff} title={total === 0 && !q && !kindFilter && !statusFilter ? t("assets.emptyNoAssets") : t("assets.emptyNoMatch")} />
          )}
          {(initialLoading || items.length > 0) && (
            <CatalogTableFrame tableClassName="admin-assets-table admin-assets-catalog-table">
              <thead>
                <tr>
                  <th>{t("assets.colPreview")}</th>
                  <SortableHeader label={t("products.colName")} column="key" sort={sortState} onToggle={toggleSort} directionLabels={sortDirectionLabels(t, "key")} />
                  <th>{t("assets.colType")}</th>
                  <SortableHeader className="admin-assets-column--file" label={t("assets.colFile")} column="sizeBytes" sort={sortState} onToggle={toggleSort} directionLabels={sortDirectionLabels(t, "sizeBytes")} />
                  <SortableHeader label={t("assets.colLastValidated")} column="lastValidatedAt" sort={sortState} onToggle={toggleSort} directionLabels={sortDirectionLabels(t, "lastValidatedAt")} />
                  <th className="admin-assets-column--availability">{t("assets.colPublicAvailability")}</th>
                  <th>{t("assets.colReferencedBy")}</th>
                  <th aria-label={t("actions.actionsColumnLabel", { ns: "common" })} />
                </tr>
              </thead>
              <tbody>
                {initialLoading ? <CatalogTableLoadingRows columns={8} /> : items.map((asset) => (
                  <tr key={asset.id} className="admin-assets-row">
                    <td className="admin-assets-image-cell">
                      <div className="admin-assets-preview-cell">
                        <AssetImageState asset={asset} hideEmptyStateLabel />
                        <PreviewStatusBadge asset={asset} compact />
                      </div>
                    </td>
                    <td className="admin-assets-name-cell">
                      <div className="admin-assets-name-block">
                        <strong>{asset._displayName}</strong>
                        <small>{asset._displayPath}</small>
                      </div>
                    </td>
                    <td>
                      <div className="admin-assets-type-stack">
                        <StatusBadge status={asset.kind} />
                        <StatusBadge status={asset.status} />
                      </div>
                    </td>
                    <td className="admin-assets-column--file">
                      <div className="admin-assets-file-stack">
                        <span className="admin-assets-file-size">{formatSize(asset.sizeBytes)}</span>
                        <span className="admin-assets-file-mime">{asset.mimeType ?? "-"}</span>
                      </div>
                    </td>
                    <td><span className="admin-assets-validation-date">{formatDate(asset.lastValidatedAt)}</span></td>
                    <td className="admin-assets-column--availability"><PublicAvailabilityBadge asset={asset} /></td>
                    <td>
                      <div className="admin-assets-ref-cell">
                        {(asset.referencedBy?.length ?? 0) > 0 ? (
                          <button
                            type="button"
                            className="admin-assets-ref-link"
                            onClick={() => setReferenceDialog({ assetName: asset._displayName, items: asset.referencedBy })}
                          >
                            {formatReferenceCount(asset.referencedBy)}
                          </button>
                        ) : (
                          <span className="admin-assets-ref-count">{formatReferenceCount(asset.referencedBy)}</span>
                        )}
                      </div>
                    </td>
                    <td className="admin-row-actions--icon">
                      <div className="admin-row-actions admin-row-actions--icon">
                      <button
                        type="button"
                        className="admin-assets-button admin-assets-button--icon"
                        aria-label={actionId === asset.id ? t("assets.validatingAssetNamed", { name: asset._displayName }) : t("assets.validateAssetNamed", { name: asset._displayName })}
                        title={actionId === asset.id ? t("assets.validatingAssetNamed", { name: asset._displayName }) : t("assets.validateAssetNamed", { name: asset._displayName })}
                        disabled={actionId === asset.id || isBatchValidating}
                        onClick={() => validateOne(asset)}
                      >
                        <CheckCheck size={14} />
                      </button>
                      <ActionMenu
                        items={[
                          ...(["MODEL", "HDR"].includes(asset.kind)
                            ? [{
                                key: "regenerate-preview",
                                label: actionId === `preview-${asset.id}` ? t("assets.queueingPreviewRegen") : t("assets.regeneratePreview"),
                                icon: RefreshCcw,
                                disabled: isBatchValidating || !assetCanRegeneratePreview(asset) || actionId === `preview-${asset.id}`,
                                onSelect: () => regeneratePreview(asset),
                              }]
                            : []),
                          {
                            key: "edit",
                            label: t("assets.editAsset"),
                            icon: Pencil,
                            disabled: isBatchValidating,
                            onSelect: () => onNavigate(buildAssetRoute(`/admin/assets/${encodeURIComponent(asset.id)}/edit`, catalog.search)),
                          },
                        ]}
                      />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </CatalogTableFrame>
          )}
          {items.length > 0 && (
            <div className="admin-catalog-bottom-pager"><CompactPager hasPrev={offset > 0} hasNext={offset + limit < total} onPrev={() => paginate(Math.max(0, offset - limit))} onNext={() => paginate(offset + limit)} /></div>
          )}
          {showBackToTop && (
            <button
              type="button"
              className="admin-assets-backtotop"
              aria-label={t("assets.backToTop")}
              title={t("assets.backToTop")}
              onClick={() => document.getElementById("admin-main")?.scrollTo({ top: 0, behavior: "smooth" })}
            >
              <ArrowUp size={16} />
            </button>
          )}
        </div>
      </AdminListWorkspace>
    </section>
  );
}

export function AssetUploadPage({ adminApiKey, onNavigate, listSearch = "", modal = false, onClose = null, defaultTags = [] }) {
  const { t } = useTranslation("admin");
  const formatSize = useFormatSize();
  const [capabilities, setCapabilities] = useState(null);
  const [file, setFile] = useState(null);
  const [keySuffix, setKeySuffix] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [form, setForm] = useState({ name: "", description: "" });
  const [state, setState] = useState({ phase: "idle", progress: 0, asset: null, error: null });
  const [controller, setController] = useState(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState(null);

  useEffect(() => {
    loadUploadCapabilities(adminApiKey)
      .then(setCapabilities)
      .catch((error) => setState((current) => ({ ...current, phase: "failed", error })));
  }, [adminApiKey]);

  const ext = file ? fileExtension(file.name) : "";
  const kind = detectKindFromExt(ext);
  const key = file ? buildAssetStorageKey(kind, file.name, keySuffix) : "";
  const isUploading = ["creating", "uploading", "validating"].includes(state.phase);
  const maxSizeBytes = capabilities?.maxBytesByKind?.[kind] ?? Number.POSITIVE_INFINITY;
  const sizeTooLarge = Boolean(file) && file.size > maxSizeBytes;
  const canSubmit =
    Boolean(file) &&
    Boolean(key) &&
    !sizeTooLarge &&
    capabilities?.directUpload &&
    !isUploading &&
    !["ready", "pending", "invalid", "failed"].includes(state.phase);

  useEffect(() => {
    if (!file || kind !== "IMAGE") {
      setLocalPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setLocalPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file, kind]);

  function pickFile(nextFile) {
    if (!nextFile) return;
    setFile(nextFile);
    setKeySuffix(createShortId());
    const stem = nextFile.name.slice(0, nextFile.name.lastIndexOf(".") === -1 ? undefined : nextFile.name.lastIndexOf("."));
    setForm((current) => ({ ...current, name: stem }));
    setState({ phase: "idle", progress: 0, asset: null, error: null });
  }

  async function startUpload(event) {
    event.preventDefault();
    if (!canSubmit) return;
    const abortController = new AbortController();
    let closeAfterSuccess = false;
    let successMessage = "";
    setController(abortController);
    setState({ phase: "creating", progress: 0, asset: null, error: null });
    try {
      const prepared = await createUpload({
        key,
        kind,
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveContentType(file, ext),
        ...(form.name.trim() ? { name: form.name.trim() } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        ...(kind === "MODEL" && defaultTags.length ? { tags: defaultTags } : {}),
      }, adminApiKey);
      setState({ phase: "uploading", progress: 0, asset: prepared.asset, error: null });
      await uploadAssetFile(prepared.upload, file, {
        signal: abortController.signal,
        onProgress: (progress) => setState((current) => ({ ...current, progress })),
      });
      setState((current) => ({ ...current, phase: "validating", progress: 100 }));
      const completed = await completeUpload(prepared.asset.id, adminApiKey);
      setState({ phase: completed.status === "READY" ? "ready" : "invalid", progress: 100, asset: completed, error: null });
      if (modal && completed.status === "READY") {
        closeAfterSuccess = true;
        successMessage = t("assets.toastUploaded");
      }
    } catch (error) {
      setState((current) => ({ ...current, phase: "failed", error }));
    } finally {
      setController(null);
      if (closeAfterSuccess) {
        onClose?.(successMessage);
      }
    }
  }

  async function abort() {
    controller?.abort();
    if (!state.asset) return;
    try {
      const asset = await cancelUpload(state.asset.id, adminApiKey);
      setState({ phase: "cancelled", progress: 0, asset, error: null });
    } catch (error) {
      setState((current) => ({ ...current, phase: "failed", error }));
    }
  }

  function handleClose() {
    if (isUploading) {
      controller?.abort();
      if (state.asset) {
        cancelUpload(state.asset.id, adminApiKey).catch(() => {});
      }
    }
    onClose?.();
  }

  const content = (
    <section className={modal ? "admin-asset-modal-panel" : "admin-card"}>
      {!modal && (
        <div className="admin-card-header">
          <div><h2>{t("assets.uploadHeading")}</h2><p>{t("assets.uploadTagline")}</p></div>
          {state.asset && <AssetStatus asset={state.asset} />}
        </div>
      )}
      {!capabilities && !state.error && <p className="admin-muted">{t("assets.loadingGeneric")}</p>}
      {capabilities && !capabilities.directUpload && (
        <p className="admin-muted">{t("assets.directUploadUnavailable", { provider: capabilities.provider })}</p>
      )}
      {capabilities?.directUpload && (
        <form className="admin-form admin-asset-modal-form" onSubmit={startUpload}>
          <div className="admin-asset-modal-scroll">
            <div
              className={`asset-drop-zone${isDragOver ? " asset-drop-zone--over" : ""}${file ? " asset-drop-zone--has-file" : ""}`}
              onDragOver={(event) => { event.preventDefault(); setIsDragOver(true); }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(event) => { event.preventDefault(); setIsDragOver(false); pickFile(event.dataTransfer?.files?.[0]); }}
              onClick={() => { if (!file) document.getElementById("asset-file-input")?.click(); }}
            >
              <input
                id="asset-file-input"
                type="file"
                aria-label={t("assets.fileFieldAriaLabel")}
                style={{ display: "none" }}
                accept=".glb,.gltf,.hdr,.png,.jpg,.jpeg,.webp"
                onChange={(event) => pickFile(event.target.files?.[0])}
              />
              {file ? (
                <div className="asset-drop-zone__file">
                  {localPreviewUrl && <img className="asset-drop-zone__preview" src={localPreviewUrl} alt="" />}
                  <StatusBadge status={kind} />
                  <span className="asset-drop-zone__filename">{file.name}</span>
                  <span className="admin-muted">{formatSize(file.size)}</span>
                  <button
                    type="button"
                    className="admin-link-button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setFile(null);
                      setKeySuffix("");
                      setState({ phase: "idle", progress: 0, asset: null, error: null });
                    }}
                  >
                    {t("assets.remove")}
                  </button>
                </div>
              ) : (
                <div className="asset-drop-zone__prompt">
                  <p>{t("assets.dropPromptPrefix")}<button type="button" className="admin-link-button" onClick={(event) => { event.stopPropagation(); document.getElementById("asset-file-input")?.click(); }}>{t("assets.browse")}</button></p>
                  <p className="admin-muted">{t("assets.allowedTypes")}</p>
                </div>
              )}
            </div>

            {file && (
              <fieldset className="admin-fieldset admin-asset-form-grid">
                {sizeTooLarge && <p className="admin-error" role="alert">{t("assets.fileTooLarge")}</p>}
                <label>
                  <span className="admin-field-label-row">{t("assets.assetNameLabel")} <CharacterCounter value={form.name} max={ASSET_NAME_MAX_LENGTH} /></span>
                  <input maxLength={ASSET_NAME_MAX_LENGTH} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder={t("assets.assetNamePlaceholder")} />
                </label>
                <label className="admin-asset-form-grid__full admin-readonly-field">
                  <span>{t("assets.storageKeyLabel")} <span className="admin-asset-readonly-tag">{t("assets.autoTag")}</span></span>
                  <input value={key} readOnly disabled />
                </label>
                <label className="admin-asset-form-grid__full">
                  <span className="admin-field-label-row">{t("assets.descriptionLabel")} <span className="admin-muted">{t("assets.optionalTag")}</span> <CharacterCounter value={form.description} max={ASSET_DESCRIPTION_MAX_LENGTH} /></span>
                  <textarea maxLength={ASSET_DESCRIPTION_MAX_LENGTH} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} rows={2} placeholder={t("assets.descriptionPlaceholder")} />
                </label>
              </fieldset>
            )}

            {isUploading && (
              <div className="admin-upload-progress">
                <progress max="100" value={state.progress} />
                <span>{state.phase} {state.progress}%</span>
              </div>
            )}
            {state.phase === "cancelled" && <p className="admin-muted">{t("assets.uploadCancelled")}</p>}
            {state.phase === "pending" && <p className="admin-muted">{t("assets.uploadPendingNotice")}</p>}
            {state.error && <AdminError error={state.error} />}
            {state.asset && ["ready", "invalid"].includes(state.phase) && <AssetDetails asset={state.asset} />}
          </div>

          <div className="admin-form-actions">
            <button type="submit" className="admin-assets-button admin-assets-button--primary" disabled={!canSubmit}>
              <Upload size={14} />
              {t("assets.uploadAsset")}
            </button>
            {!isUploading && (
              <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => (modal ? handleClose() : onNavigate(buildAssetRoute("/admin/assets", listSearch)))}>
                <X size={14} />
                {t("actions.cancel", { ns: "common" })}
              </button>
            )}
            {isUploading && <button type="button" className="admin-assets-button admin-assets-button--danger" onClick={abort}><X size={14} />{t("assets.abort")}</button>}
            {state.asset && ["invalid", "failed", "pending"].includes(state.phase) && (
              <button type="button" className="admin-assets-button" onClick={() => onNavigate(buildAssetRoute(`/admin/assets/${encodeURIComponent(state.asset.id)}/edit`, listSearch))}>
                <Pencil size={14} />
                {t("assets.openAsset")}
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );

  if (!modal) return content;

  return (
    <AssetModalFrame
      title={t("assets.uploadHeading")}
      description={t("assets.uploadDialogDesc")}
      onClose={handleClose}
      status={state.asset ? <AssetStatus asset={state.asset} /> : null}
    >
      {content}
    </AssetModalFrame>
  );
}

export function AssetEditorPage({ adminApiKey, assetId, onNavigate, search, modal = false, onClose = null }) {
  const { t } = useTranslation("admin");
  const [form, setForm] = useState({ name: "", description: "", status: "READY", key: "", kind: "MODEL", tags: [] });
  const [asset, setAsset] = useState(null);
  const [state, setState] = useState({ loading: true, saving: false, validating: false, completing: false, deleting: false, regenerating: false, error: null });
  const toast = useToast();

  useEffect(() => {
    const controller = new AbortController();
    loadAdminAsset(assetId, adminApiKey, { signal: controller.signal })
      .then((item) => {
        setAsset(item);
        const meta = item.metadata ?? {};
        setForm({
          name: meta.name ?? "",
          description: meta.description ?? meta.upload?.description ?? "",
          status: item.status,
          key: item.key,
          kind: item.kind,
          tags: item.tags ?? [],
        });
        setState((current) => ({ ...current, loading: false }));
      })
      .catch((error) => {
        if (error.name !== "AbortError") {
          setState((current) => ({ ...current, loading: false, error }));
        }
      });
    return () => controller.abort();
  }, [adminApiKey, assetId]);

  // Preview jobs run in the background with no push update; poll while one is
  // queued so the badge flips to READY/FAILED without a manual refresh. Only
  // the asset record is refreshed here, never the form, so in-progress edits
  // to name/description are not clobbered.
  useEffect(() => {
    const queued = ["PENDING", "PROCESSING"].includes(asset?.previewStatus ?? "");
    if (!queued) return undefined;
    const interval = setInterval(() => {
      loadAdminAsset(assetId, adminApiKey).then(setAsset).catch(() => {});
    }, 4000);
    return () => clearInterval(interval);
  }, [asset?.previewStatus, assetId, adminApiKey]);

  async function save(event) {
    event.preventDefault();
    setState((current) => ({ ...current, saving: true, error: null }));
    try {
      const payload = {
        key: form.key,
        kind: form.kind,
        status: form.status,
        ...(form.name.trim() ? { name: form.name.trim() } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        tags: form.tags,
      };
      const saved = await updateAsset(assetId, payload, adminApiKey);
      setAsset(saved);
      const meta = saved.metadata ?? {};
      setForm({
        name: meta.name ?? "",
        description: meta.description ?? meta.upload?.description ?? "",
        status: saved.status,
        key: saved.key,
        kind: saved.kind,
        tags: saved.tags ?? [],
      });
      setState((current) => ({ ...current, saving: false }));
      toast?.(t("assets.toastSaved"));
      if (modal) onClose?.();
    } catch (error) {
      setState((current) => ({ ...current, saving: false, error }));
    }
  }

  async function complete() {
    setState((current) => ({ ...current, completing: true, error: null }));
    try {
      const completed = await completeUpload(asset.id, adminApiKey);
      setAsset(completed);
      setForm((current) => ({ ...current, status: completed.status }));
      setState((current) => ({ ...current, completing: false }));
      toast?.(t("assets.toastUploadCompleted", { status: completed.status }));
    } catch (error) {
      setState((current) => ({ ...current, completing: false, error }));
    }
  }

  async function validateCurrent() {
    if (!asset) return;
    setState((current) => ({ ...current, validating: true, error: null }));
    try {
      const updated = await validateAsset(asset.id, adminApiKey);
      setAsset(updated);
      const meta = updated.metadata ?? {};
      setForm({
        name: meta.name ?? "",
        description: meta.description ?? meta.upload?.description ?? "",
        status: updated.status,
        key: updated.key,
        kind: updated.kind,
        tags: updated.tags ?? [],
      });
      setState((current) => ({ ...current, validating: false }));
      toast?.(t("assets.toastValidationCompleted"));
    } catch (error) {
      setState((current) => ({ ...current, validating: false, error }));
    }
  }

  const hasStagedUpload = asset?.status === "PENDING" && Boolean(asset?.metadata?.upload?.uploadKey);
  const invalidKey = !form.key.trim() || /^(?:https?:)?\/\//i.test(form.key) || form.key.includes("..") || form.key.includes("\\");
  const previewQueued = ["PENDING", "PROCESSING"].includes(asset?.previewStatus ?? "");
  const isReferenced = (asset?.referencedBy?.length ?? 0) > 0;
  const kindChanged = Boolean(asset) && form.kind !== asset.kind;
  const kindOptions = asset?.kind === "OTHER" ? ["MODEL", "HDR", "IMAGE", "OTHER"] : ["MODEL", "HDR", "IMAGE"];
  const canSetReady = asset?.status === "READY";

  const content = (
    <section className={modal ? "admin-asset-modal-panel" : "admin-card"}>
      {!modal && (
        <div className="admin-card-header">
          <div><h2>{t("assets.editHeading")}</h2><p>{asset?.key ?? assetId}</p></div>
          {asset && <AssetStatus asset={asset} />}
        </div>
      )}
      {state.loading && <FormSkeleton rows={4} />}
      {new URLSearchParams(search).get("message") && <p className="admin-success">{new URLSearchParams(search).get("message")}</p>}
      {state.error && <AdminError error={state.error} />}
      {!state.loading && (
        <form className="admin-form admin-asset-modal-form" noValidate onSubmit={save}>
          <div className="admin-asset-modal-scroll">
            <fieldset className="admin-fieldset admin-asset-form-grid admin-asset-form-grid--summary">
              <label>
                <span className="admin-field-label-row">{t("assets.assetNameLabel")} <CharacterCounter value={form.name} max={ASSET_NAME_MAX_LENGTH} /></span>
                <input maxLength={ASSET_NAME_MAX_LENGTH} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder={t("assets.assetNamePlaceholder")} />
              </label>
              <label>
                <span>{t("products.statusLabel")}</span>
                <select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>
                  <option value="READY" disabled={!canSetReady}>{t("status.READY", { ns: "common" })}{canSetReady ? "" : t("assets.readyOptionLocked")}</option>
                  <option value="PENDING">{t("assets.pendingOption")}</option>
                  <option value="INVALID">{t("assets.invalidOption")}</option>
                  <option value="MISSING">{t("assets.missingOption")}</option>
                </select>
              </label>
              <label className="admin-asset-form-grid__full">
                <span className="admin-field-label-row">{t("assets.descriptionLabel")} <span className="admin-muted">{t("assets.optionalTag")}</span> <CharacterCounter value={form.description} max={ASSET_DESCRIPTION_MAX_LENGTH} /></span>
                <textarea maxLength={ASSET_DESCRIPTION_MAX_LENGTH} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} rows={2} placeholder={t("assets.descriptionPlaceholder")} />
              </label>
            </fieldset>

            <fieldset className="admin-fieldset admin-asset-form-grid admin-asset-form-grid--storage">
              <legend>{t("assets.storageLegend")}</legend>
              <label className="admin-asset-form-grid__full admin-readonly-field">
                <span>{t("assets.keyLabel")}</span>
                <input value={form.key} readOnly disabled placeholder={t("assets.storageKeyPlaceholder")} />
              </label>
              {invalidKey && <p className="admin-error admin-asset-form-grid__full" role="alert">{t("assets.invalidKeyError")}</p>}
              <label>
                <span>{t("assets.kindLabel")}</span>
                <select
                  value={form.kind}
                  disabled={isReferenced}
                  title={isReferenced ? t("assets.kindLockedTitle") : undefined}
                  onChange={(event) => setForm((current) => ({
                    ...current,
                    kind: event.target.value,
                    ...(event.target.value === "MODEL" ? {} : { tags: current.tags.filter((tag) => tag !== "PRODUCT_EXPERIENCE_ROOM") }),
                  }))}
                >
                  {kindOptions.map((kind) => <option key={kind}>{kind}</option>)}
                </select>
              </label>
              {isReferenced && (
                <p className="admin-muted admin-asset-form-grid__full">
                  {t("assets.kindLockedNotice")}
                </p>
              )}
              {!isReferenced && kindChanged && (
                <p className="admin-error admin-asset-form-grid__full" role="alert">
                  {t("assets.kindChangeWarning")}
                </p>
              )}
              <label className="admin-readonly-field">
                <span>{t("assets.publicUrlLabel")}</span>
                <input value={asset?.publicUrl ?? ""} readOnly disabled />
              </label>
              {form.kind === "MODEL" && (
                <label className="admin-toggle-row admin-asset-form-grid__full">
                  <input
                    type="checkbox"
                    checked={form.tags.includes("PRODUCT_EXPERIENCE_ROOM")}
                    onChange={(event) => setForm((current) => ({
                      ...current,
                      tags: event.target.checked
                        ? [...new Set([...current.tags, "PRODUCT_EXPERIENCE_ROOM"])]
                        : current.tags.filter((tag) => tag !== "PRODUCT_EXPERIENCE_ROOM"),
                    }))}
                  />
                  <span>{t("assets.experienceRoomTag")}</span>
                </label>
              )}
            </fieldset>

            {asset && (
              <AssetDetails
                asset={asset}
                adminApiKey={adminApiKey}
                state={state}
                hasStagedUpload={hasStagedUpload}
                previewQueued={previewQueued}
                onCompleteUpload={complete}
                onValidate={validateCurrent}
                onDelete={null}
                onAssetUpdated={(updated) => {
                  setAsset(updated);
                  setState((current) => ({ ...current, error: null }));
                }}
              />
            )}
          </div>

          <div className="admin-form-actions admin-form-actions--modal-footer">
            <button type="submit" className="admin-assets-button admin-assets-button--primary" disabled={invalidKey || state.saving}>
              <CheckCheck size={14} />
              {state.saving ? t("assets.saving") : t("assets.saveChanges")}
            </button>
            <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => (modal ? onClose?.() : onNavigate(buildAssetRoute("/admin/assets", search)))}>
              <X size={14} />
              {modal ? t("actions.cancel", { ns: "common" }) : t("assets.backToList")}
            </button>
          </div>
        </form>
      )}
    </section>
  );

  if (!modal) return content;

  return (
    <AssetModalFrame
      title={t("assets.editHeading")}
      description={asset?.key ?? assetId}
      onClose={onClose}
      status={asset ? <AssetStatus asset={asset} /> : null}
    >
      {content}
    </AssetModalFrame>
  );
}

export function AssetCreatePage({ adminApiKey, onNavigate, listSearch = "" }) {
  const { t } = useTranslation("admin");
  const [form, setForm] = useState({ key: "", kind: "MODEL", status: "READY", name: "", description: "", tags: [] });
  const [state, setState] = useState({ saving: false, error: null });

  async function save(event) {
    event.preventDefault();
    setState({ saving: true, error: null });
    try {
      const asset = await createAsset({
        key: form.key.trim(),
        kind: form.kind,
        status: form.status,
        ...(form.name.trim() ? { name: form.name.trim() } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        tags: form.tags,
      }, adminApiKey);
      onNavigate(buildAssetRoute(`/admin/assets/${encodeURIComponent(asset.id)}/edit`, listSearch, {
        message: t("messages.createdSuccessfully", { ns: "common" }),
      }));
    } catch (error) {
      setState({ saving: false, error });
    }
  }

  return (
    <section className="admin-card">
      <div className="admin-card-header">
        <div><h2>{t("assets.createHeading")}</h2><p>{t("assets.createTagline")}</p></div>
      </div>
      {state.error && <AdminError error={state.error} />}
      <form className="admin-form" onSubmit={save}>
        <fieldset className="admin-fieldset">
          <label>
            <span>{t("assets.storageKeyLabel")}</span>
            <input value={form.key} onChange={(event) => setForm((current) => ({ ...current, key: event.target.value }))} placeholder={t("assets.storageKeyPlaceholder")} />
          </label>
          <label>
            <span>{t("assets.kindLabel")}</span>
            <select value={form.kind} onChange={(event) => setForm((current) => ({
              ...current,
              kind: event.target.value,
              ...(event.target.value === "MODEL" ? {} : { tags: current.tags.filter((tag) => tag !== "PRODUCT_EXPERIENCE_ROOM") }),
            }))}>
              {["MODEL", "HDR", "IMAGE", "OTHER"].map((kind) => <option key={kind}>{kind}</option>)}
            </select>
          </label>
          <label>
            <span>{t("products.statusLabel")}</span>
            <select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>
              {["READY", "PENDING", "INVALID", "MISSING"].map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
          {form.kind === "MODEL" && (
            <label className="admin-toggle-row">
              <input
                type="checkbox"
                checked={form.tags.includes("PRODUCT_EXPERIENCE_ROOM")}
                onChange={(event) => setForm((current) => ({
                  ...current,
                  tags: event.target.checked
                    ? [...new Set([...current.tags, "PRODUCT_EXPERIENCE_ROOM"])]
                    : current.tags.filter((tag) => tag !== "PRODUCT_EXPERIENCE_ROOM"),
                }))}
              />
              <span>{t("assets.experienceRoomTag")}</span>
            </label>
          )}
          <label>
            <span className="admin-field-label-row">{t("assets.assetNameLabel")} <CharacterCounter value={form.name} max={ASSET_NAME_MAX_LENGTH} /></span>
            <input maxLength={ASSET_NAME_MAX_LENGTH} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} />
          </label>
          <label>
            <span className="admin-field-label-row">{t("assets.descriptionLabel")} <CharacterCounter value={form.description} max={ASSET_DESCRIPTION_MAX_LENGTH} /></span>
            <textarea maxLength={ASSET_DESCRIPTION_MAX_LENGTH} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} rows={2} />
          </label>
        </fieldset>
        <div className="admin-form-actions">
          <button type="submit" className="admin-assets-button admin-assets-button--primary" disabled={state.saving || !form.key.trim()}>
            <Upload size={14} />
            {state.saving ? t("products.creating") : t("assets.createAssetButton")}
          </button>
          <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => onNavigate(buildAssetRoute("/admin/assets", listSearch))}>
            <X size={14} />
            {t("actions.cancel", { ns: "common" })}
          </button>
        </div>
      </form>
    </section>
  );
}

// Per-column asc/desc labels for the shared <SortableHeader> — asset columns
// need domain-specific phrasing (e.g. "Oldest first") instead of generic A-Z/Z-A.
function sortDirectionLabels(t, column) {
  const labels = {
    key: { asc: t("assets.sortAZ"), desc: t("assets.sortZA") },
    sizeBytes: { asc: t("assets.sortSizeAsc"), desc: t("assets.sortSizeDesc") },
    lastValidatedAt: { asc: t("assets.sortOldestFirst"), desc: t("assets.sortNewestFirst") },
  };
  return labels[column] ?? { asc: t("assets.sortAscending"), desc: t("assets.sortDescending") };
}

function CharacterCounter({ value, max }) {
  const length = String(value ?? "").length;
  return <span className="admin-character-counter">{length}/{max}</span>;
}

function AssetModalFrame({ title, description, status = null, dialogClassName = "", onClose, children }) {
  const { t } = useTranslation("common");

  return (
    <Modal layout="raw" size="wide" title={title} onClose={onClose} className={`admin-asset-dialog ${dialogClassName}`.trim()}>
      <div className="admin-dialog-inner admin-dialog-inner--modal">
        <div className="admin-dialog-header admin-asset-dialog__header">
          <div>
            <h3 className="admin-dialog-title">{title}</h3>
            <p className="admin-dialog-desc">{description}</p>
          </div>
          <div className="admin-asset-dialog__header-actions">
            {status}
            <button type="button" className="admin-dialog-close admin-dialog-close--bare" aria-label={t("actions.close")} onClick={() => onClose?.()}>
              <X size={16} />
            </button>
          </div>
        </div>
        {children}
      </div>
    </Modal>
  );
}

function AssetDetails({
  asset,
  adminApiKey,
  state = {},
  hasStagedUpload = false,
  previewQueued,
  onCompleteUpload,
  onValidate,
  onDelete,
  onAssetUpdated,
}) {
  const { t } = useTranslation("admin");
  const formatSize = useFormatSize();
  const formatDate = useFormatDate();
  const references = asset.referencedBy ?? [];
  const showActions = hasStagedUpload || Boolean(onValidate) || Boolean(onDelete);
  const canUploadPreviewImage = Boolean(adminApiKey && onAssetUpdated);
  const canRegeneratePreview = Boolean(
    adminApiKey
    && onAssetUpdated
    && ["MODEL", "HDR"].includes(asset.kind)
    && asset.status === "READY",
  );
  // Provisional-Asset retry is disabled with its unsafe legacy backend path.
  // New uploads use AssetUploadSession; existing rows require operator triage.
  const canRetryUpload = false;
  const complexity = asset.metadata?.modelComplexity;
  const complexityBudget = asset.metadata?.modelComplexityBudget;

  return (
    <fieldset className="admin-fieldset admin-asset-details">
      <legend>{t("assets.inspectionLegend")}</legend>
      <div className="admin-asset-details__hero">
        <AssetImageState asset={asset} size="large" />
        <div className="admin-asset-details__facts">
          <p><strong>{t("assets.publicUrlLabel")}</strong><code title={asset.publicUrl}>{asset.publicUrl}</code></p>
          <p><strong>{t("assets.sizeFact")}</strong><span>{formatSize(asset.sizeBytes)}</span></p>
          <p><strong>{t("assets.mimeFact")}</strong><span>{asset.mimeType ?? "-"}</span></p>
          <p><strong>{t("assets.lastValidatedFact")}</strong><span>{formatDate(asset.lastValidatedAt)}</span></p>
          <p><strong>{t("assets.previewStatusFact")}</strong><span><PreviewStatusFact asset={asset} /></span></p>
          {asset.previewError?.message && <p><strong>{t("assets.previewErrorFact")}</strong><span>{asset.previewError.message}</span></p>}
        </div>
      </div>
      {asset.kind === "MODEL" && complexity && (
        <div className="admin-asset-details__facts" aria-label="Model complexity">
          <p><strong>Complexity analysis</strong><span>{complexity.analysisStatus === "UNAVAILABLE" ? "Revalidate to calculate" : `Schema v${complexity.schemaVersion ?? 1}`}</span></p>
          {complexity.analysisStatus !== "UNAVAILABLE" && (
            <>
              <p><strong>Triangles / primitives</strong><span>{Number(complexity.triangles ?? 0).toLocaleString()} / {Number(complexity.primitives ?? 0).toLocaleString()}</span></p>
              <p><strong>Materials / textures</strong><span>{Number(complexity.materials ?? 0).toLocaleString()} / {Number(complexity.textures ?? 0).toLocaleString()}</span></p>
              <p><strong>Texture pixels / maximum</strong><span>{Number(complexity.totalTexturePixels ?? 0).toLocaleString()} / {Number(complexity.maxTextureDimension ?? 0).toLocaleString()} px</span></p>
              <p><strong>Budget / preview tier</strong><span>{complexityBudget?.level ?? "unknown"} / {complexityBudget?.level === "recommended_exceeded" ? "constrained" : "balanced"}</span></p>
            </>
          )}
        </div>
      )}
      {showActions && (
        <div className="admin-asset-inline-actions">
          {hasStagedUpload && (
            <button type="button" className="admin-assets-button" disabled={state.completing} onClick={onCompleteUpload}>
              <Upload size={14} />
              {state.completing ? t("assets.completingUpload") : t("assets.completeUpload")}
            </button>
          )}
          {onValidate && (
            <button
              type="button"
              className="admin-assets-button admin-assets-button--primary admin-assets-button--icon"
              aria-label={state.validating ? t("assets.validatingAsset") : t("assets.validateAsset")}
              title={state.validating ? t("assets.validatingAsset") : t("assets.validateAsset")}
              disabled={state.validating}
              onClick={onValidate}
            >
              <CheckCheck size={14} />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              className="admin-assets-button admin-assets-button--danger admin-assets-button--icon"
              aria-label={references.length > 0 ? t("assets.referencedCannotDelete") : state.deleting ? t("assets.deletingAsset") : t("assets.deleteAsset")}
              title={references.length > 0 ? t("assets.referencedCannotDelete") : state.deleting ? t("assets.deletingAsset") : t("assets.deleteAsset")}
              disabled={references.length > 0 || state.deleting}
              onClick={onDelete}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      )}
      {canRetryUpload && (
        <RetryUploadPanel asset={asset} adminApiKey={adminApiKey} onRetried={onAssetUpdated} />
      )}
      {canUploadPreviewImage && (
        <ManualPreviewImageUpload
          asset={asset}
          adminApiKey={adminApiKey}
          disabled={previewQueued}
          onAttached={onAssetUpdated}
        />
      )}
      {canRegeneratePreview && (
        <PreviewRegenerationPanel
          asset={asset}
          adminApiKey={adminApiKey}
          disabled={asset.previewStatus === "PROCESSING"}
          onQueued={onAssetUpdated}
        />
      )}
      <pre className="admin-json-output">{JSON.stringify({ metadata: asset.metadata, validationErrors: asset.validationErrors, referencedBy: references }, null, 2)}</pre>
    </fieldset>
  );
}

function PreviewRegenerationPanel({ asset, adminApiKey, disabled, onQueued }) {
  const { t } = useTranslation("admin");
  const [cameraMode, setCameraMode] = useState("AUTO_BOUNDS");
  const [backgroundMode, setBackgroundMode] = useState("AUTO_CONTRAST");
  const [state, setState] = useState({ queueing: false, error: null });

  async function submit() {
    setState({ queueing: true, error: null });
    const renderProfile = cameraMode === "AUTO_BOUNDS" && backgroundMode === "AUTO_CONTRAST"
      ? undefined
      : {
          ...(cameraMode !== "AUTO_BOUNDS" ? { camera: { mode: cameraMode } } : {}),
          ...(backgroundMode !== "AUTO_CONTRAST" ? { background: { mode: backgroundMode } } : {}),
        };
    try {
      const result = await regenerateAssetPreview(asset.id, adminApiKey, renderProfile);
      onQueued({ ...asset, previewStatus: result.previewStatus, previewMode: "AUTO" });
      setState({ queueing: false, error: null });
    } catch (error) {
      setState({ queueing: false, error });
    }
  }

  return (
    <fieldset className="admin-fieldset admin-asset-preview-profile">
      <legend>{t("assets.previewCompositionLegend")}</legend>
      <p className="admin-muted">{t("assets.previewCompositionHint")}</p>
      <label>
        <span>{t("assets.previewCameraLabel")}</span>
        <select value={cameraMode} disabled={disabled || state.queueing} onChange={(event) => setCameraMode(event.target.value)}>
          <option value="AUTO_BOUNDS">{t("assets.previewCameraAuto")}</option>
          <option value="THREE_QUARTER_LEFT">{t("assets.previewCameraLeft")}</option>
          <option value="THREE_QUARTER_RIGHT">{t("assets.previewCameraRight")}</option>
        </select>
      </label>
      <label>
        <span>{t("assets.previewBackgroundLabel")}</span>
        <select value={backgroundMode} disabled={disabled || state.queueing} onChange={(event) => setBackgroundMode(event.target.value)}>
          <option value="AUTO_CONTRAST">{t("assets.previewBackgroundAuto")}</option>
          <option value="STUDIO_LIGHT">{t("assets.previewBackgroundLight")}</option>
          <option value="STUDIO_NEUTRAL">{t("assets.previewBackgroundNeutral")}</option>
          <option value="STUDIO_DARK">{t("assets.previewBackgroundDark")}</option>
        </select>
      </label>
      <button type="button" className="admin-assets-button" disabled={disabled || state.queueing} onClick={submit}>
        <RefreshCcw size={14} />
        {state.queueing ? t("assets.queueingPreviewRegen") : t("assets.regeneratePreview")}
      </button>
      {state.error && <AdminError error={state.error} />}
    </fieldset>
  );
}

function RetryUploadPanel({ asset, adminApiKey, onRetried }) {
  const { t } = useTranslation("admin");
  const formatSize = useFormatSize();
  const [file, setFile] = useState(null);
  const [state, setState] = useState({ phase: "idle", progress: 0, error: null });
  const activeControllerRef = useRef(null);
  const activeUploadAssetIdRef = useRef(null);
  const toast = useToast();

  useEffect(() => {
    return () => {
      activeControllerRef.current?.abort();
      const activeUploadAssetId = activeUploadAssetIdRef.current;
      if (activeUploadAssetId) {
        cancelUpload(activeUploadAssetId, adminApiKey).catch(() => {});
      }
    };
  }, [adminApiKey]);

  const ext = file ? fileExtension(file.name) : "";
  const detectedKind = file ? detectKindFromExt(ext) : null;
  const kindMismatch = Boolean(file) && detectedKind !== asset.kind;
  const busy = ["creating", "uploading", "validating"].includes(state.phase);
  const canRetry = Boolean(file) && !kindMismatch && !busy;
  const inputId = `asset-retry-upload-${asset.id}`;

  async function submitRetry() {
    if (!canRetry) return;
    const abortController = new AbortController();
    activeControllerRef.current = abortController;
    activeUploadAssetIdRef.current = null;
    setState({ phase: "creating", progress: 0, error: null });
    try {
      const prepared = await createUpload({
        assetId: asset.id,
        key: asset.key,
        kind: asset.kind,
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveContentType(file, ext),
      }, adminApiKey);
      activeUploadAssetIdRef.current = prepared.asset.id;
      onRetried(prepared.asset);
      setState({ phase: "uploading", progress: 0, error: null });
      await uploadAssetFile(prepared.upload, file, {
        signal: abortController.signal,
        onProgress: (progress) => setState((current) => ({ ...current, progress })),
      });
      setState((current) => ({ ...current, phase: "validating", progress: 100 }));
      const completed = await completeUpload(prepared.asset.id, adminApiKey);
      onRetried(completed);
      setFile(null);
      setState({ phase: completed.status === "READY" ? "ready" : "invalid", progress: 100, error: null });
      toast?.(completed.status === "READY" ? t("assets.toastRetrySucceeded") : t("assets.toastRetryStillInvalid"));
    } catch (error) {
      if (error.name === "AbortError") {
        setState({ phase: "cancelled", progress: 0, error: null });
      } else {
        setState({ phase: "failed", progress: 0, error });
      }
    } finally {
      activeControllerRef.current = null;
      activeUploadAssetIdRef.current = null;
    }
  }

  async function abortRetry() {
    activeControllerRef.current?.abort();
    const activeUploadAssetId = activeUploadAssetIdRef.current;
    if (activeUploadAssetId) {
      await cancelUpload(activeUploadAssetId, adminApiKey).catch(() => {});
    }
    activeControllerRef.current = null;
    activeUploadAssetIdRef.current = null;
    setState({ phase: "cancelled", progress: 0, error: null });
  }

  return (
    <section className="admin-asset-preview-upload">
      <div className="admin-asset-preview-upload__header">
        <div>
          <strong>{t("assets.retryHeading")}</strong>
          <p className="admin-muted">
            {t("assets.retryDescSuffix", { state: asset.status === "MISSING" ? t("assets.retryDescMissing") : t("assets.retryDescInvalid") })}
          </p>
        </div>
      </div>
      <div className="admin-asset-preview-upload__body">
        <input
          id={inputId}
          type="file"
          hidden
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setState({ phase: "idle", progress: 0, error: null });
          }}
        />
        <div className={`asset-drop-zone asset-drop-zone--compact${file ? " asset-drop-zone--has-file" : ""}`}>
          {file ? (
            <div className="asset-drop-zone__file">
              <StatusBadge status={detectedKind ?? asset.kind} />
              <span className="asset-drop-zone__filename">{file.name}</span>
              <span className="admin-muted">{formatSize(file.size)}</span>
              <button
                type="button"
                className="admin-link-button"
                disabled={busy}
                onClick={() => {
                  setFile(null);
                  setState({ phase: "idle", progress: 0, error: null });
                }}
              >
                {t("assets.remove")}
              </button>
            </div>
          ) : (
            <div className="asset-drop-zone__prompt">
              <p>{t("assets.selectReplacementFile", { key: asset.key })}</p>
              <button type="button" className="admin-assets-button admin-assets-button--ghost" disabled={busy} onClick={() => document.getElementById(inputId)?.click()}>
                <Upload size={14} />
                {t("assets.chooseFile")}
              </button>
            </div>
          )}
        </div>
        {file && kindMismatch && (
          <p className="admin-error" role="alert">{t("assets.kindMismatchError", { kind: asset.kind })}</p>
        )}
        {busy && (
          <div className="admin-upload-progress">
            <progress max="100" value={state.progress} />
            <span>{state.phase} {state.progress}%</span>
          </div>
        )}
        <div className="admin-asset-inline-actions">
          <button type="button" className="admin-assets-button" disabled={!canRetry} onClick={submitRetry}>
            <RefreshCcw size={14} />
            {busy ? t("assets.retrying") : t("assets.retryUpload")}
          </button>
          {busy && (
            <button type="button" className="admin-assets-button admin-assets-button--danger" onClick={abortRetry}>
              <X size={14} />
              {t("assets.abort")}
            </button>
          )}
        </div>
      </div>
      {state.phase === "cancelled" && <p className="admin-muted">{t("assets.retryCancelled")}</p>}
      {state.error && <AdminError error={state.error} />}
    </section>
  );
}

function ManualPreviewImageUpload({ asset, adminApiKey, disabled, onAttached }) {
  const { t } = useTranslation("admin");
  const formatSize = useFormatSize();
  const [capabilities, setCapabilities] = useState(null);
  const [file, setFile] = useState(null);
  const [previewKeySuffix, setPreviewKeySuffix] = useState("");
  const [state, setState] = useState({ phase: "idle", progress: 0, error: null });
  const activeControllerRef = useRef(null);
  const activeUploadAssetIdRef = useRef(null);
  const toast = useToast();

  useEffect(() => {
    loadUploadCapabilities(adminApiKey)
      .then(setCapabilities)
      .catch((error) => setState((current) => ({ ...current, error })));
  }, [adminApiKey]);

  useEffect(() => {
    return () => {
      activeControllerRef.current?.abort();
      const activeUploadAssetId = activeUploadAssetIdRef.current;
      if (activeUploadAssetId) {
        cancelUpload(activeUploadAssetId, adminApiKey).catch(() => {});
      }
    };
  }, [adminApiKey]);

  const ext = file ? fileExtension(file.name) : "";
  const previewKey = file ? buildManualPreviewKey(asset, file.name, previewKeySuffix) : "";
  const kind = detectKindFromExt(ext);
  const busy = ["creating", "uploading", "attaching"].includes(state.phase);
  const fileValid = kind === "IMAGE";
  const maxSizeBytes = capabilities?.maxBytesByKind?.IMAGE ?? Number.POSITIVE_INFINITY;
  const sizeTooLarge = Boolean(file) && file.size > maxSizeBytes;
  const canUpload = Boolean(file) && fileValid && !sizeTooLarge && capabilities?.directUpload && !busy && !disabled;
  const inputId = `asset-preview-image-${asset.id}`;

  async function submitImage() {
    if (!canUpload) return;
    const abortController = new AbortController();
    activeControllerRef.current = abortController;
    activeUploadAssetIdRef.current = null;
    setState({ phase: "creating", progress: 0, error: null });
    try {
      const prepared = await createUpload({
        key: previewKey,
        kind: "IMAGE",
        filename: file.name,
        declaredSizeBytes: file.size,
        declaredContentType: resolveContentType(file, ext),
        name: `${asset.metadata?.name || asset.key} preview`,
        description: `Manual preview image for asset ${asset.id}`,
      }, adminApiKey);
      activeUploadAssetIdRef.current = prepared.asset.id;
      setState({ phase: "uploading", progress: 0, error: null });
      await uploadAssetFile(prepared.upload, file, {
        signal: abortController.signal,
        onProgress: (progress) => setState((current) => ({ ...current, progress })),
      });
      const completedImage = await completeUpload(prepared.asset.id, adminApiKey);
      setState({ phase: "attaching", progress: 100, error: null });
      const updated = await attachAssetPreviewImage(asset.id, completedImage.id, adminApiKey);
      onAttached(updated);
      setFile(null);
      setState({ phase: "done", progress: 100, error: null });
      toast?.(t("assets.toastPreviewAttached"));
    } catch (error) {
      if (error.name === "AbortError") {
        setState({ phase: "cancelled", progress: 0, error: null });
      } else {
        setState({ phase: "failed", progress: 0, error });
      }
      if (activeUploadAssetIdRef.current) {
        await cancelUpload(activeUploadAssetIdRef.current, adminApiKey).catch(() => {});
      }
    } finally {
      activeControllerRef.current = null;
      activeUploadAssetIdRef.current = null;
    }
  }

  async function abortPreviewUpload() {
    activeControllerRef.current?.abort();
    const activeUploadAssetId = activeUploadAssetIdRef.current;
    if (activeUploadAssetId) {
      await cancelUpload(activeUploadAssetId, adminApiKey).catch(() => {});
    }
    activeControllerRef.current = null;
    activeUploadAssetIdRef.current = null;
    setState({ phase: "cancelled", progress: 0, error: null });
  }

  return (
    <section className="admin-asset-preview-upload">
      <div className="admin-asset-preview-upload__header">
        <div>
          <strong>{t("assets.previewImageHeading")}</strong>
          <p className="admin-muted">{t("assets.previewImageTagline")}</p>
        </div>
        {disabled && <span className="admin-asset-readonly-tag">{t("assets.inQueueTag")}</span>}
      </div>
      {disabled && <p className="admin-muted">{t("assets.previewInQueueNotice")}</p>}
      {!capabilities && !state.error && <p className="admin-muted">{t("assets.checkingUploadSupport")}</p>}
      {capabilities && !capabilities.directUpload && (
        <p className="admin-muted">{t("assets.directUploadUnavailable", { provider: capabilities.provider })}</p>
      )}
      {capabilities?.directUpload && (
        <div className="admin-asset-preview-upload__body">
          <input
            id={inputId}
            type="file"
            accept=".png,.jpg,.jpeg,.webp"
            hidden
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setPreviewKeySuffix(event.target.files?.[0] ? createShortId() : "");
              setState({ phase: "idle", progress: 0, error: null });
            }}
          />
          <div className={`asset-drop-zone asset-drop-zone--compact${file ? " asset-drop-zone--has-file" : ""}${disabled ? " asset-drop-zone--disabled" : ""}`}>
            {file ? (
              <div className="asset-drop-zone__file">
                <StatusBadge status="IMAGE" />
                <span className="asset-drop-zone__filename">{file.name}</span>
                <span className="admin-muted">{formatSize(file.size)}</span>
                <button
                  type="button"
                  className="admin-link-button"
                  disabled={busy}
                  onClick={() => {
                    setFile(null);
                    setPreviewKeySuffix("");
                    setState({ phase: "idle", progress: 0, error: null });
                  }}
                >
                  {t("assets.remove")}
                </button>
              </div>
            ) : (
              <div className="asset-drop-zone__prompt">
                <p>{t("assets.selectPreviewImagePrompt")}</p>
                <button type="button" className="admin-assets-button admin-assets-button--ghost" disabled={disabled || busy} onClick={() => document.getElementById(inputId)?.click()}>
                  <Upload size={14} />
                  {t("assets.chooseImage")}
                </button>
              </div>
            )}
          </div>
          {file && (
            <div className="admin-asset-preview-upload__meta">
              {!fileValid && <p className="admin-error" role="alert">{t("assets.previewImageInvalidType")}</p>}
              {sizeTooLarge && <p className="admin-error" role="alert">{t("assets.previewImageTooLarge")}</p>}
              <p className="admin-muted">{t("assets.uploadKeyLabel")} <code>{previewKey}</code></p>
            </div>
          )}
          {busy && (
            <div className="admin-upload-progress">
              <progress max="100" value={state.progress} />
              <span>{state.phase} {state.progress}%</span>
            </div>
          )}
          <div className="admin-asset-inline-actions">
            <button type="button" className="admin-assets-button" disabled={!canUpload} onClick={submitImage}>
              <ImageIcon size={14} />
              {busy ? t("assets.uploading") : t("assets.addImage")}
            </button>
            {busy && (
              <button type="button" className="admin-assets-button admin-assets-button--danger" onClick={abortPreviewUpload}>
                <X size={14} />
                {t("assets.abort")}
              </button>
            )}
          </div>
        </div>
      )}
      {state.phase === "cancelled" && <p className="admin-muted">{t("assets.previewImageCancelled")}</p>}
      {state.error && <AdminError error={state.error} />}
    </section>
  );
}

function useFormatReferenceCount() {
  const { t } = useTranslation("admin");
  return (items) => t("assets.refsCount", { count: items?.length ?? 0 });
}

function useFormatSize() {
  const { i18n } = useTranslation();
  return (value) => {
    if (value == null) return "-";
    const bytes = Number(value);
    return bytes >= 1_000_000
      ? `${(bytes / 1_000_000).toLocaleString(i18n.language, { maximumFractionDigits: 2, minimumFractionDigits: 2 })} MB`
      : `${bytes.toLocaleString(i18n.language)} B`;
  };
}

function useFormatDate() {
  const { t, i18n } = useTranslation("common");
  return (value) => (value ? new Date(value).toLocaleString(i18n.language) : t("time.never"));
}

function withDisplayName(item) {
  const display = getAssetDisplayParts(item);
  return { ...item, _displayName: display.name, _displayPath: display.path };
}

function AssetImageState({ asset, size = "default", hideEmptyStateLabel = false }) {
  const { t } = useTranslation("admin");
  const preview = useAssetImageState(asset);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [failedPreviewUrl, setFailedPreviewUrl] = useState(null);
  const displayPreview = failedPreviewUrl === preview.url
    ? {
        ...preview,
        url: null,
        label: t("assets.imageError"),
        badgeLabel: t("assets.errorBadge"),
        tone: "error",
        icon: <TriangleAlert size={16} />,
      }
    : preview;

  return (
    <>
      <div className={`admin-assets-preview admin-assets-preview--${displayPreview.tone}${size === "large" ? " admin-assets-preview--large" : ""}`}>
        {displayPreview.url ? (
          <button
            type="button"
            className="admin-assets-preview-clickable"
            aria-label={t("assets.viewFullSize")}
            title={t("assets.clickToEnlarge")}
            onClick={() => setLightboxOpen(true)}
          >
            <img className="admin-assets-image-thumb" src={displayPreview.url} alt="" loading="lazy" onError={() => setFailedPreviewUrl(preview.url)} />
          </button>
        ) : (
          <div
            className="admin-assets-preview__empty"
            role={hideEmptyStateLabel ? undefined : "status"}
            aria-label={hideEmptyStateLabel ? undefined : displayPreview.label}
            aria-hidden={hideEmptyStateLabel ? "true" : undefined}
            title={displayPreview.label}
          >
            {displayPreview.icon}
          </div>
        )}
      </div>
      {lightboxOpen && displayPreview.url && (
        <ImageLightbox url={displayPreview.url} onClose={() => setLightboxOpen(false)} />
      )}
    </>
  );
}

function ImageLightbox({ url, onClose }) {
  const { t } = useTranslation("admin");

  return (
    <Modal variant="bare" title={t("assets.imagePreviewAriaLabel")} onClose={onClose} overlayClassName="admin-lightbox-overlay">
      <img
        className="admin-lightbox-image"
        src={url}
        alt=""
        onMouseDown={(e) => e.stopPropagation()}
      />
    </Modal>
  );
}

function PreviewStatusBadge({ asset, compact = false }) {
  const preview = useAssetImageState(asset);
  return (
    <span
      className={`admin-assets-preview-badge admin-assets-preview-badge--${preview.tone}${compact ? " admin-assets-preview-badge--compact" : ""}`}
      role={compact ? "img" : undefined}
      aria-label={compact ? preview.badgeLabel : undefined}
      title={compact ? preview.badgeLabel : undefined}
    >
      {preview.icon}
      {!compact && preview.badgeLabel}
    </span>
  );
}

function resolveAssetPreviewUrl(asset) {
  if (asset.kind === "IMAGE") return asset.publicUrl ?? null;
  return asset.previewImage?.publicUrl ?? null;
}

function PreviewStatusFact({ asset }) {
  const { t } = useTranslation("admin");
  if (asset.kind === "IMAGE") return t("assets.notApplicable");
  if (!asset.previewStatus) return t("assets.none");
  return t(`status.${asset.previewStatus}`, { ns: "common", defaultValue: asset.previewStatus });
}

function assetCanRegeneratePreview(asset) {
  return ["MODEL", "HDR"].includes(asset.kind) && asset.status === "READY" && asset.previewStatus !== "PROCESSING";
}

function useAssetImageState(asset) {
  const { t } = useTranslation("admin");
  const previewUrl = resolveAssetPreviewUrl(asset);
  if (previewUrl) {
    return {
      url: previewUrl,
      label: t("assets.imageReady"),
      badgeLabel: asset.kind === "IMAGE" ? t("assets.sourceImage") : t("assets.previewReady"),
      tone: "ready",
      icon: <ImageIcon size={16} />,
    };
  }
  if (["PENDING", "PROCESSING"].includes(asset.previewStatus)) {
    return {
      url: null,
      label: t("assets.inQueueLabel"),
      badgeLabel: t("assets.queuedBadge"),
      tone: "queue",
      icon: <Clock3 size={16} />,
    };
  }
  if (asset.status === "MISSING" || asset.previewStatus === "FAILED" || asset.previewError || asset.status === "INVALID") {
    return {
      url: null,
      label: asset.status === "MISSING" ? t("assets.imageMissing") : t("assets.imageError"),
      badgeLabel: asset.status === "MISSING" ? t("assets.missingBadge") : t("assets.errorBadge"),
      tone: "error",
      icon: asset.status === "MISSING" ? <ImageOff size={16} /> : <TriangleAlert size={16} />,
    };
  }
  return {
    url: null,
    label: t("assets.noImageLabel"),
    badgeLabel: t("assets.noImageLabel"),
    tone: "empty",
    icon: <ShieldAlert size={16} />,
  };
}
