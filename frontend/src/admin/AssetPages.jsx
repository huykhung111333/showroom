import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDown,
  ArrowDownUp,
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
  ConfirmDialog,
  FormSkeleton,
  Pagination,
  StatusBadge,
  useBodyScrollLock,
  useListControls,
  usePagination,
  useToast,
} from "./AdminCommon";
import {
  attachAssetPreviewImage,
  cancelUpload,
  completeUpload,
  createAsset,
  createUpload,
  deleteAsset,
  deleteInvalidAssets,
  loadAdminAsset,
  loadAdminAssets,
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

const STATUS_VALUES = ["READY", "PROCESSING", "PENDING", "INVALID", "MISSING", "FAILED"];

const IMAGE_FILTER_VALUES = ["ALL", "HAS_IMAGE", "EMPTY"];

const SIZE_FILTER_VALUES = ["ALL", "EMPTY", "LT_1MB", "GTE_1MB"];

const VALIDATED_FILTER_VALUES = ["ALL", "VALIDATED", "NEVER"];

const REFERENCE_FILTER_VALUES = ["ALL", "REFERENCED", "UNREFERENCED"];

const ASSET_NAME_MAX_LENGTH = 255;
const ASSET_DESCRIPTION_MAX_LENGTH = 500;

const ASSET_FILTER_DEFS = {
  image: {
    filter(item, value) {
      const hasImage = Boolean(resolveAssetPreviewUrl(item));
      return value === "HAS_IMAGE" ? hasImage : !hasImage;
    },
    sortValue(item) {
      return resolveAssetPreviewUrl(item) ? 1 : 0;
    },
  },
  name: {
    filter(item, value) {
      return includesText(item._displayName, value) || includesText(item.key, value);
    },
    sortValue(item) {
      return item._displayName ?? item.key ?? "";
    },
  },
  kind: {
    filter(item, value) {
      return item.kind === value;
    },
    sortValue(item) {
      return item.kind ?? "";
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
  size: {
    filter(item, value) {
      const size = Number(item.sizeBytes ?? 0);
      if (value === "EMPTY") return !item.sizeBytes;
      if (value === "LT_1MB") return size > 0 && size < 1_000_000;
      if (value === "GTE_1MB") return size >= 1_000_000;
      return true;
    },
    sortValue(item) {
      return Number(item.sizeBytes ?? -1);
    },
  },
  mime: {
    filter(item, value) {
      return includesText(item.mimeType, value);
    },
    sortValue(item) {
      return item.mimeType ?? "";
    },
  },
  lastValidated: {
    filter(item, value) {
      return value === "VALIDATED" ? Boolean(item.lastValidatedAt) : !item.lastValidatedAt;
    },
    sortValue(item) {
      return item.lastValidatedAt ? new Date(item.lastValidatedAt).getTime() : -1;
    },
  },
  referencedBy: {
    filter(item, value) {
      const count = item.referencedBy?.length ?? 0;
      if (value === "REFERENCED") return count > 0;
      if (value === "UNREFERENCED") return count === 0;
      return true;
    },
    sortValue(item) {
      return item.referencedBy?.length ?? 0;
    },
  },
};

const ASSET_LIST_OPTIONS = {
  searchFields: ["_displayName", "key", "mimeType"],
  filterDefs: ASSET_FILTER_DEFS,
  initialFilters: {
    image: "ALL",
    kind: "ALL",
    status: "ALL",
    size: "ALL",
    lastValidated: "ALL",
    referencedBy: "ALL",
  },
  // No explicit sort key: keep the server's createdAt-desc order so newly
  // uploaded/created assets stay near the top instead of sinking to the
  // bottom under the "last validated" sort (new assets have no validation yet).
  initialSort: { key: null, direction: "asc" },
};

const ASSET_FILTER_QUERY_KEYS = ["image", "kind", "status", "size", "lastValidated", "referencedBy"];
const ASSET_FILTER_ALLOWED_VALUES = {
  image: new Set(IMAGE_FILTER_VALUES),
  kind: new Set(["ALL", ...KIND_VALUES]),
  status: new Set(["ALL", ...STATUS_VALUES, "INVALID", "MISSING"]),
  size: new Set(SIZE_FILTER_VALUES),
  lastValidated: new Set(VALIDATED_FILTER_VALUES),
  referencedBy: new Set(REFERENCE_FILTER_VALUES),
};

export function AssetStatus({ asset }) {
  const { t } = useTranslation("admin");
  if (!asset) return <span className="admin-muted">{t("assets.unlinked")}</span>;
  return <StatusBadge status={asset.status} />;
}

export function AssetListPage({ adminApiKey, onNavigate, search, routeKind = "assets-list", assetId = null }) {
  const { t } = useTranslation("admin");
  const formatSize = useFormatSize();
  const formatDate = useFormatDate();
  const formatReferenceCount = useFormatReferenceCount();
  const [state, setState] = useState({ items: [], loading: true, actionId: null, error: null });
  const [showDeleteInvalidConfirm, setShowDeleteInvalidConfirm] = useState(false);
  const [referenceDialog, setReferenceDialog] = useState(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const toast = useToast();
  const searchParams = useMemo(() => new URLSearchParams(search), [search]);

  const load = useCallback((options = {}) => loadAdminAssets(adminApiKey, options).then((items) => {
    const standaloneItems = items
      .filter(isCatalogAsset)
      .map(withDisplayName);
    setState((current) => ({
      ...current,
      items: standaloneItems,
      loading: false,
      actionId: null,
      error: null,
    }));
  }).catch((error) => {
    if (error.name === "AbortError") return;
    setState((current) => ({ ...current, loading: false, actionId: null, error }));
  }), [adminApiKey]);

  useEffect(() => {
    const controller = new AbortController();
    load({ signal: controller.signal });
    return () => controller.abort();
  }, [load]);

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
      load();
      if (attempts >= 5) {
        clearInterval(previewPollRef.current);
        previewPollRef.current = null;
      }
    }, 4000);
  }

  const {
    query,
    setQuery,
    filters,
    setFilters,
    updateFilter,
    sort,
    toggleSort,
    filtered,
  } = useListControls(state.items, ASSET_LIST_OPTIONS);

  const { page, pageCount, pageItems, goTo } = usePagination(filtered, 20);

  useEffect(() => {
    const nextFilters = filtersFromAssetSearchParams(searchParams);
    setFilters((current) => filtersEqual(current, nextFilters) ? current : nextFilters);
  }, [searchParams, setFilters]);

  useEffect(() => {
    goTo(0);
  }, [query, filters, sort, goTo]);

  useEffect(() => {
    function onScroll() {
      setShowBackToTop(window.scrollY > 560);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isBatchValidating = state.actionId === "all";
  const showUploadModal = routeKind === "asset-upload";
  const showEditModal = routeKind === "asset-edit" && Boolean(assetId);
  const activeFilterCount = Object.values(filters).filter((value) => value !== "ALL" && value !== "").length;

  async function validateOne(asset) {
    setState((current) => ({ ...current, actionId: asset.id, error: null }));
    setState((current) => ({
      ...current,
      items: current.items.map((item) => (item.id === asset.id ? { ...item, status: "PROCESSING" } : item)),
    }));
    try {
      const updated = await validateAsset(asset.id, adminApiKey);
      setState((current) => ({
        ...current,
        actionId: null,
        items: current.items.map((item) => (item.id === updated.id ? withDisplayName(updated) : item)),
      }));
      toast?.(t("assets.toastValidated", { key: asset.key }));
    } catch (error) {
      setState((current) => ({
        ...current,
        actionId: null,
        error,
        items: current.items.map((item) => (item.id === asset.id ? { ...item, status: asset.status } : item)),
      }));
    }
  }

  async function validateAll() {
    setState((current) => ({ ...current, actionId: "all", error: null }));
    try {
      const result = await validateAllAssets(adminApiKey);
      await load();
      toast?.(t("assets.toastValidatedAll", { count: result.validated.length }));
    } catch (error) {
      setState((current) => ({ ...current, actionId: null, error }));
    }
  }

  async function deleteInvalid() {
    setShowDeleteInvalidConfirm(false);
    setState((current) => ({ ...current, actionId: "delete-invalid", error: null }));
    try {
      const result = await deleteInvalidAssets(adminApiKey);
      await load();
      const message = result.skipped > 0
        ? t("assets.toastDeletedInvalidWithSkipped", { deleted: result.deleted, skipped: result.skipped })
        : t("assets.toastDeletedInvalid", { deleted: result.deleted });
      toast?.(message);
    } catch (error) {
      setState((current) => ({ ...current, actionId: null, error }));
    }
  }

  async function generateMissingPreviews() {
    setState((current) => ({ ...current, actionId: "preview-backfill", error: null }));
    try {
      const result = await backfillAssetPreviews({ onlyMissing: true, limit: 50 }, adminApiKey);
      await load();
      pollAfterPreviewQueued();
      toast?.(t("assets.toastQueuedPreviewJobs", { count: result.queued }));
    } catch (error) {
      setState((current) => ({ ...current, actionId: null, error }));
    }
  }

  async function regeneratePreview(asset) {
    setState((current) => ({ ...current, actionId: `preview-${asset.id}`, error: null }));
    try {
      await regenerateAssetPreview(asset.id, adminApiKey);
      await load();
      pollAfterPreviewQueued();
      toast?.(t("assets.toastQueuedPreviewRegen", { key: asset.key }));
    } catch (error) {
      setState((current) => ({ ...current, actionId: null, error }));
    }
  }

  function closeModal() {
    void load();
    onNavigate("/admin/assets");
  }

  return (
    <section className="admin-card admin-assets-card">
      {showDeleteInvalidConfirm && (
        <ConfirmDialog
          title={t("assets.deleteAllInvalidTitle")}
          description={t("assets.deleteAllInvalidDesc")}
          confirmLabel={t("assets.deleteInvalidConfirm")}
          confirmVariant="danger"
          onConfirm={deleteInvalid}
          onCancel={() => setShowDeleteInvalidConfirm(false)}
        />
      )}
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
      {showUploadModal && <AssetUploadPage adminApiKey={adminApiKey} onNavigate={onNavigate} modal onClose={closeModal} />}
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

      {state.loading && <p className="admin-muted">{t("assets.loading")}</p>}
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
                  placeholder={t("assets.searchPlaceholder")}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </span>
            </label>
            <div className="admin-assets-toolbar__summary" aria-label={t("assets.searchResultsSummaryAriaLabel")}>
              <span>{t("assets.resultsCount", { count: filtered.length })}</span>
              <span>{t("assets.totalCount", { count: state.items.length })}</span>
            </div>
            <div className="admin-assets-actions">
              <button
                type="button"
                className="admin-assets-button admin-assets-button--primary"
                aria-label={t("assets.validateAllAriaLabel")}
                title={t("assets.validateAllAriaLabel")}
                disabled={isBatchValidating || state.actionId === "delete-invalid"}
                onClick={validateAll}
              >
                <CheckCheck size={14} />
                <span className="admin-assets-button__label">{isBatchValidating ? t("assets.validating") : t("assets.validateAll")}</span>
              </button>
              <button
                type="button"
                className="admin-assets-button"
                aria-label={t("assets.generateMissingPreviewsAriaLabel")}
                title={t("assets.generateMissingPreviewsAriaLabel")}
                disabled={isBatchValidating || state.actionId === "preview-backfill"}
                onClick={generateMissingPreviews}
              >
                <RefreshCcw size={14} />
                <span className="admin-assets-button__label">{state.actionId === "preview-backfill" ? t("assets.queueing") : t("assets.generateMissingPreviews")}</span>
              </button>
              <button
                type="button"
                className="admin-assets-button admin-assets-button--danger"
                aria-label={t("assets.deleteInvalidAriaLabel")}
                title={t("assets.deleteInvalidAriaLabel")}
                disabled={isBatchValidating || state.actionId === "delete-invalid"}
                onClick={() => setShowDeleteInvalidConfirm(true)}
              >
                <Trash2 size={14} />
                <span className="admin-assets-button__label">{state.actionId === "delete-invalid" ? t("assets.deleting") : t("assets.deleteInvalid")}</span>
              </button>
              <button
                type="button"
                className="admin-assets-button"
                aria-label={t("assets.uploadAsset")}
                title={t("assets.uploadAsset")}
                disabled={isBatchValidating}
                onClick={() => onNavigate("/admin/assets/upload")}
              >
                <Upload size={14} />
                <span className="admin-assets-button__label">{t("assets.uploadAsset")}</span>
              </button>
            </div>
          </div>

          <section className="admin-assets-filters" aria-label={t("assets.filtersAriaLabel")}>
            <div className="admin-assets-filters__header">
              <strong><Filter size={14} /> {t("products.filtersHeading")}</strong>
              <button
                type="button"
                className="admin-assets-filters__clear"
                disabled={activeFilterCount === 0}
                onClick={() => setFilters(ASSET_LIST_OPTIONS.initialFilters)}
              >
                {t("products.clearFilters")}
              </button>
              <span>{t("products.activeFiltersCount", { count: activeFilterCount })}</span>
            </div>
            <div className="admin-assets-filters__grid">
              <label className="admin-assets-filter-field">
                <span>{t("assets.previewFilterLabel")}</span>
                <select className="admin-select" value={filters.image} onChange={(event) => updateFilter("image", event.target.value)}>
                  {IMAGE_FILTER_VALUES.map((value) => (
                    <option key={value} value={value}>
                      {value === "ALL" ? t("assets.imageFilter.preview") : value === "HAS_IMAGE" ? t("assets.imageFilter.hasPreview") : t("assets.imageFilter.noPreview")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>{t("assets.kindFilterLabel")}</span>
                <select className="admin-select" value={filters.kind} onChange={(event) => updateFilter("kind", event.target.value)}>
                  <option value="ALL">{t("assets.allKinds")}</option>
                  {KIND_VALUES.map((value) => <option key={value} value={value}>{t(`assetKind.${value}`, { ns: "common" })}</option>)}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>{t("products.statusLabel")}</span>
                <select className="admin-select" value={filters.status} onChange={(event) => updateFilter("status", event.target.value)}>
                  <option value="ALL">{t("products.allStatuses")}</option>
                  {STATUS_VALUES.map((value) => (
                    <option key={value} value={value}>
                      {["READY", "PROCESSING", "PENDING", "FAILED"].includes(value)
                        ? t(`status.${value}`, { ns: "common" })
                        : t(`products.modelState.${value}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>{t("assets.sizeFilterLabel")}</span>
                <select className="admin-select" value={filters.size} onChange={(event) => updateFilter("size", event.target.value)}>
                  {SIZE_FILTER_VALUES.map((value) => (
                    <option key={value} value={value}>
                      {value === "ALL" ? t("assets.sizeFilter.size") : value === "EMPTY" ? t("assets.sizeFilter.empty") : value === "LT_1MB" ? t("assets.sizeFilter.lt1mb") : t("assets.sizeFilter.gte1mb")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>{t("assets.validatedFilterLabel")}</span>
                <select className="admin-select" value={filters.lastValidated} onChange={(event) => updateFilter("lastValidated", event.target.value)}>
                  {VALIDATED_FILTER_VALUES.map((value) => (
                    <option key={value} value={value}>
                      {value === "NEVER" ? t("assets.validatedFilter.never") : t("assets.validatedFilter.validated")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="admin-assets-filter-field">
                <span>{t("assets.referencesFilterLabel")}</span>
                <select className="admin-select" value={filters.referencedBy} onChange={(event) => updateFilter("referencedBy", event.target.value)}>
                  {REFERENCE_FILTER_VALUES.map((value) => (
                    <option key={value} value={value}>
                      {value === "ALL" ? t("assets.referenceFilter.references") : value === "REFERENCED" ? t("assets.referenceFilter.referenced") : t("assets.referenceFilter.unused")}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>

          {filtered.length === 0 && (
            <p className="admin-muted">
              {state.items.length === 0 ? t("assets.emptyNoAssets") : t("assets.emptyNoMatch")}
            </p>
          )}
          {filtered.length > 0 && (
            <div className="admin-table-wrapper">
              <table className="admin-table admin-assets-table">
                <thead>
                  <tr>
                    <SortableHeader label={t("assets.colImage")} column="image" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label={t("products.colName")} column="name" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label={t("assets.colType")} column="kind" sort={sort} onToggle={toggleSort} />
                    <th>{t("products.colPreview")}</th>
                    <SortableHeader label={t("assets.colFile")} column="size" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label={t("assets.colLastValidated")} column="lastValidated" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label={t("assets.colReferencedBy")} column="referencedBy" sort={sort} onToggle={toggleSort} />
                    <th aria-label={t("actions.actionsColumnLabel", { ns: "common" })} />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((asset) => (
                    <tr key={asset.id} className={`admin-assets-row admin-assets-row--${(asset.kind ?? "other").toLowerCase()}`}>
                      <td className="admin-assets-image-cell">
                        <AssetImageState asset={asset} />
                      </td>
                      <td className="admin-assets-name-cell">
                        <div className="admin-assets-name-block">
                          <strong>{asset._displayName}</strong>
                          <small>{asset.key}</small>
                        </div>
                      </td>
                      <td>
                        <div className="admin-assets-type-stack">
                          <StatusBadge status={asset.kind} />
                          <StatusBadge status={asset.status} />
                        </div>
                      </td>
                      <td><PreviewStatusBadge asset={asset} /></td>
                      <td>
                        <div className="admin-assets-file-stack">
                          <span className="admin-assets-data-pill">{formatSize(asset.sizeBytes)}</span>
                          <span className="admin-assets-data-pill admin-assets-data-pill--muted">{asset.mimeType ?? "-"}</span>
                        </div>
                      </td>
                      <td><span className="admin-assets-data-pill">{formatDate(asset.lastValidatedAt)}</span></td>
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
                      <td className="admin-row-actions admin-row-actions--icon">
                        <button
                          type="button"
                          className="admin-assets-button admin-assets-button--primary admin-assets-button--icon"
                          aria-label={state.actionId === asset.id ? t("assets.validatingAsset") : t("assets.validateAsset")}
                          title={state.actionId === asset.id ? t("assets.validatingAsset") : t("assets.validateAsset")}
                          disabled={state.actionId === asset.id || isBatchValidating}
                          onClick={() => validateOne(asset)}
                        >
                          <CheckCheck size={14} />
                        </button>
                        {["MODEL", "HDR"].includes(asset.kind) && (
                          <button
                            type="button"
                            className="admin-assets-button admin-assets-button--icon"
                            aria-label={state.actionId === `preview-${asset.id}` ? t("assets.queueingPreviewRegen") : t("assets.regeneratePreview")}
                            title={state.actionId === `preview-${asset.id}` ? t("assets.queueingPreviewRegen") : t("assets.regeneratePreview")}
                            disabled={isBatchValidating || !assetCanRegeneratePreview(asset) || state.actionId === `preview-${asset.id}`}
                            onClick={() => regeneratePreview(asset)}
                          >
                            <RefreshCcw size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="admin-assets-button admin-assets-button--ghost admin-assets-button--icon"
                          aria-label={t("assets.editAsset")}
                          title={t("assets.editAsset")}
                          disabled={isBatchValidating}
                          onClick={() => onNavigate(`/admin/assets/${encodeURIComponent(asset.id)}/edit`)}
                        >
                          <Pencil size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Pagination page={page} pageCount={pageCount} total={filtered.length} pageSize={20} goTo={goTo} />
            </div>
          )}
          {showBackToTop && (
            <button
              type="button"
              className="admin-assets-backtotop"
              aria-label={t("assets.backToTop")}
              title={t("assets.backToTop")}
              onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            >
              <ArrowUp size={16} />
            </button>
          )}
        </>
      )}
    </section>
  );
}

function filtersFromAssetSearchParams(params) {
  const next = { ...ASSET_LIST_OPTIONS.initialFilters };
  for (const key of ASSET_FILTER_QUERY_KEYS) {
    const value = params.get(key);
    if (value && ASSET_FILTER_ALLOWED_VALUES[key]?.has(value)) {
      next[key] = value;
    }
  }
  return next;
}

function filtersEqual(a, b) {
  return ASSET_FILTER_QUERY_KEYS.every((key) => (a?.[key] ?? "ALL") === (b?.[key] ?? "ALL"));
}

export function AssetUploadPage({ adminApiKey, onNavigate, modal = false, onClose = null }) {
  const { t } = useTranslation("admin");
  const formatSize = useFormatSize();
  const [capabilities, setCapabilities] = useState(null);
  const [file, setFile] = useState(null);
  const [keySuffix, setKeySuffix] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [form, setForm] = useState({ name: "", description: "", status: "READY" });
  const [state, setState] = useState({ phase: "idle", progress: 0, asset: null, error: null });
  const [controller, setController] = useState(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState(null);
  const toast = useToast();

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
      }, adminApiKey);
      setState({ phase: "uploading", progress: 0, asset: prepared.asset, error: null });
      await uploadAssetFile(prepared.upload, file, {
        signal: abortController.signal,
        onProgress: (progress) => setState((current) => ({ ...current, progress })),
      });
      if (form.status === "READY") {
        setState((current) => ({ ...current, phase: "validating", progress: 100 }));
        const completed = await completeUpload(prepared.asset.id, adminApiKey);
        setState({ phase: completed.status === "READY" ? "ready" : "invalid", progress: 100, asset: completed, error: null });
        if (modal && completed.status === "READY") {
          closeAfterSuccess = true;
          successMessage = t("assets.toastUploaded");
        }
      } else {
        setState({ phase: "pending", progress: 100, asset: prepared.asset, error: null });
        if (modal) {
          closeAfterSuccess = true;
          successMessage = t("assets.toastUploadedPending");
        }
      }
    } catch (error) {
      setState((current) => ({ ...current, phase: "failed", error }));
    } finally {
      setController(null);
      if (closeAfterSuccess) {
        toast?.(successMessage);
        onClose?.();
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
                <label>
                  <span>{t("products.statusLabel")}</span>
                  <select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>
                    <option value="READY">{t("assets.statusReadyOption")}</option>
                    <option value="PENDING">{t("assets.statusPendingOption")}</option>
                  </select>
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
              <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => (modal ? handleClose() : onNavigate("/admin/assets"))}>
                <X size={14} />
                {t("actions.cancel", { ns: "common" })}
              </button>
            )}
            {isUploading && <button type="button" className="admin-assets-button admin-assets-button--danger" onClick={abort}><X size={14} />{t("assets.abort")}</button>}
            {state.asset && ["invalid", "failed", "pending"].includes(state.phase) && (
              <button type="button" className="admin-assets-button" onClick={() => onNavigate(`/admin/assets/${encodeURIComponent(state.asset.id)}/edit`)}>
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
  const [form, setForm] = useState({ name: "", description: "", status: "READY", key: "", kind: "MODEL" });
  const [asset, setAsset] = useState(null);
  const [state, setState] = useState({ loading: true, saving: false, validating: false, completing: false, deleting: false, regenerating: false, error: null });
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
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
      });
      setState((current) => ({ ...current, validating: false }));
      toast?.(t("assets.toastValidationCompleted"));
    } catch (error) {
      setState((current) => ({ ...current, validating: false, error }));
    }
  }

  async function remove() {
    setShowDeleteConfirm(false);
    setState((current) => ({ ...current, deleting: true, error: null }));
    try {
      await deleteAsset(asset.id, adminApiKey);
      if (modal) {
        toast?.(t("assets.toastDeleted"));
        onClose?.();
      } else {
        onNavigate(`/admin/assets?message=${encodeURIComponent(t("assets.toastDeleted"))}`);
      }
    } catch (error) {
      setState((current) => ({ ...current, deleting: false, error }));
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
      {showDeleteConfirm && (
        <ConfirmDialog
          title={t("assets.deleteAssetTitle", { key: asset?.key })}
          description={t("assets.deleteAssetDesc")}
          confirmLabel={t("assets.deleteConfirm")}
          confirmVariant="danger"
          onConfirm={remove}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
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
                  onChange={(event) => setForm((current) => ({ ...current, kind: event.target.value }))}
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
                onDelete={() => setShowDeleteConfirm(true)}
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
            <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => (modal ? onClose?.() : onNavigate("/admin/assets"))}>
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

export function AssetCreatePage({ adminApiKey, onNavigate }) {
  const { t } = useTranslation("admin");
  const [form, setForm] = useState({ key: "", kind: "MODEL", status: "READY", name: "", description: "" });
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
      }, adminApiKey);
      onNavigate(`/admin/assets/${encodeURIComponent(asset.id)}/edit?message=${encodeURIComponent(t("messages.createdSuccessfully", { ns: "common" }))}`);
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
            <select value={form.kind} onChange={(event) => setForm((current) => ({ ...current, kind: event.target.value }))}>
              {["MODEL", "HDR", "IMAGE", "OTHER"].map((kind) => <option key={kind}>{kind}</option>)}
            </select>
          </label>
          <label>
            <span>{t("products.statusLabel")}</span>
            <select value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}>
              {["READY", "PENDING", "INVALID", "MISSING"].map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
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
          <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => onNavigate("/admin/assets")}>
            <X size={14} />
            {t("actions.cancel", { ns: "common" })}
          </button>
        </div>
      </form>
    </section>
  );
}

function SortableHeader({ label, column, sort, onToggle }) {
  const { t } = useTranslation("admin");
  const state = sort.key === column ? sort.direction : null;
  const directionLabel = state ? formatSortDirection(t, column, state) : t("assets.notSorted");
  const SortIcon = state === "asc" ? ArrowUp : state === "desc" ? ArrowDown : ArrowDownUp;

  return (
    <th aria-sort={state === "asc" ? "ascending" : state === "desc" ? "descending" : "none"}>
      <button
        type="button"
        className={`admin-table-sort${state ? " admin-table-sort--active" : ""}`}
        aria-pressed={Boolean(state)}
        title={`${label}: ${directionLabel}`}
        onClick={() => onToggle(column)}
      >
        <span className="admin-table-sort__label">{label}</span>
        <span className="admin-table-sort__state">
          {state && <span className="admin-table-sort__direction">{directionLabel}</span>}
          <SortIcon size={14} aria-hidden="true" />
        </span>
      </button>
    </th>
  );
}

function formatSortDirection(t, column, direction) {
  const labels = {
    image: { asc: t("assets.sortImageAsc"), desc: t("assets.sortImageDesc") },
    name: { asc: t("assets.sortAZ"), desc: t("assets.sortZA") },
    kind: { asc: t("assets.sortAZ"), desc: t("assets.sortZA") },
    size: { asc: t("assets.sortSizeAsc"), desc: t("assets.sortSizeDesc") },
    lastValidated: { asc: t("assets.sortOldestFirst"), desc: t("assets.sortNewestFirst") },
    referencedBy: { asc: t("assets.sortFewest"), desc: t("assets.sortMost") },
  };
  return labels[column]?.[direction] ?? (direction === "asc" ? t("assets.sortAscending") : t("assets.sortDescending"));
}

function CharacterCounter({ value, max }) {
  const length = String(value ?? "").length;
  return <span className="admin-character-counter">{length}/{max}</span>;
}

function AssetModalFrame({ title, description, status = null, dialogClassName = "", onClose, children }) {
  const { t } = useTranslation("common");
  useBodyScrollLock(true);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  function handleBackdropPointerDown(event) {
    if (event.target === event.currentTarget) onClose?.();
  }

  return (
    <div
      className="admin-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={handleBackdropPointerDown}
    >
      <div className={`admin-dialog admin-dialog--wide admin-asset-dialog ${dialogClassName}`.trim()}>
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
      </div>
    </div>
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
  const canRetryUpload =
    Boolean(adminApiKey && onAssetUpdated) &&
    ["INVALID", "MISSING"].includes(asset.status) &&
    Boolean(asset.metadata?.upload) &&
    !references.some((item) => ["PRODUCT_MODEL", "PRODUCT_THUMBNAIL"].includes(item.type));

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
      <pre className="admin-json-output">{JSON.stringify({ metadata: asset.metadata, validationErrors: asset.validationErrors, referencedBy: references }, null, 2)}</pre>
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

function includesText(value, query) {
  return String(value ?? "").toLowerCase().includes(String(query ?? "").trim().toLowerCase());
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

function isCatalogAsset(asset) {
  return asset.kind !== "OTHER";
}

function withDisplayName(item) {
  return { ...item, _displayName: item.metadata?.name || item.key };
}

function AssetImageState({ asset, size = "default" }) {
  const { t } = useTranslation("admin");
  const preview = useAssetImageState(asset);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  return (
    <>
      <div className={`admin-assets-preview admin-assets-preview--${preview.tone}${size === "large" ? " admin-assets-preview--large" : ""}`}>
        {preview.url ? (
          <button
            type="button"
            className="admin-assets-preview-clickable"
            aria-label={t("assets.viewFullSize")}
            title={t("assets.clickToEnlarge")}
            onClick={() => setLightboxOpen(true)}
          >
            <img className="admin-assets-image-thumb" src={preview.url} alt="" loading="lazy" />
          </button>
        ) : (
          <div className="admin-assets-preview__empty" role="status" aria-label={preview.label} title={preview.label}>
            {preview.icon}
          </div>
        )}
      </div>
      {lightboxOpen && preview.url && (
        <ImageLightbox url={preview.url} onClose={() => setLightboxOpen(false)} />
      )}
    </>
  );
}

function ImageLightbox({ url, onClose }) {
  const { t } = useTranslation("admin");
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="admin-lightbox-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t("assets.imagePreviewAriaLabel")}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <img
        className="admin-lightbox-image"
        src={url}
        alt=""
        onMouseDown={(e) => e.stopPropagation()}
      />
    </div>
  );
}

function PreviewStatusBadge({ asset }) {
  const preview = useAssetImageState(asset);
  return (
    <span className={`admin-assets-preview-badge admin-assets-preview-badge--${preview.tone}`}>
      {preview.icon}
      {preview.badgeLabel}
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
