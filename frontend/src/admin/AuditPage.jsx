import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, Filter, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { loadAuditEvents } from "./adminApi";
import { AdminError, CompactPager, Modal, StatusBadge } from "./AdminCommon";
import { DataTable } from "./primitives/DataTable.jsx";

const ACTIONS = [
  "auth.login",
  "upload.create",
  "upload.complete",
  "upload.cancel",
  "asset.delete",
  "asset.replace",
  "asset.preview-regenerate",
  "asset.preview-image-set",
  "asset.preview-backfill",
  "product.publish",
  "product.unpublish",
  "product.archive",
  "environment.default-change",
  "showroom.save",
  "showroom.working-copy.create",
  "showroom.working-copy.discard",
  "showroom.publish",
  "showroom.publish-changes",
];

const TARGET_TYPES = ["Asset", "Product", "Environment", "Showroom", "User"];
const PAGE_SIZE = 100;

export function AuditPage({ adminApiKey, search, onNavigate }) {
  const { t, i18n } = useTranslation("admin");
  const filters = useMemo(() => parseFilters(search), [search]);
  const requestKey = search;
  const [state, setState] = useState({ items: [], pagination: null, loadedKey: null, error: null });
  const [targetIdInput, setTargetIdInput] = useState(filters.targetId);
  const [actorEmailInput, setActorEmailInput] = useState(filters.actorEmail);
  const [organizationIdInput, setOrganizationIdInput] = useState(filters.organizationId);
  const [selectedMetadataEvent, setSelectedMetadataEvent] = useState(null);
  const debounceRef = useRef(null);
  useEffect(() => () => clearTimeout(debounceRef.current), []);
  const loading = state.loadedKey !== requestKey;
  const activeFilterCount = countActiveFilters(filters);

  useEffect(() => {
    const controller = new AbortController();
    loadAuditEvents(adminApiKey, { ...filters, limit: PAGE_SIZE, signal: controller.signal })
      .then((result) => setState({ items: result.items, pagination: result.pagination, loadedKey: requestKey, error: null }))
      .catch((error) => {
        if (error.name !== "AbortError") {
          setState({ items: [], pagination: null, loadedKey: requestKey, error });
        }
      });
    return () => controller.abort();
  }, [adminApiKey, filters, requestKey]);

  function updateFilter(name, value) {
    const params = new URLSearchParams(search);
    if (value) params.set(name, value);
    else params.delete(name);
    params.delete("offset");
    onNavigate(`/admin/audit-events${params.size ? `?${params}` : ""}`);
  }

  function handleTargetIdChange(value) {
    handleTextFilterChange("targetId", value, setTargetIdInput);
  }

  function handleTextFilterChange(name, value, setInput) {
    setInput(value);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => updateFilter(name, value), 300);
  }

  function clearFilters() {
    setTargetIdInput("");
    setActorEmailInput("");
    setOrganizationIdInput("");
    onNavigate("/admin/audit-events");
  }

  function page(offset) {
    const params = new URLSearchParams(search);
    if (offset > 0) params.set("offset", String(offset));
    else params.delete("offset");
    onNavigate(`/admin/audit-events${params.size ? `?${params}` : ""}`);
  }

  const rangeLabel = formatRange(t, state.pagination, state.items.length);

  return (
    <section className="admin-list-page admin-audit-page">
      <div className="admin-assets-topbar admin-audit-topbar">
        <label className="admin-assets-toolbar__search">
          <span className="admin-assets-searchbox">
            <Search size={15} />
            <input
              className="admin-list-search admin-assets-toolbar__search-input"
              value={targetIdInput}
              onChange={(event) => handleTargetIdChange(event.target.value)}
              placeholder={t("audit.targetIdPlaceholder")}
              aria-label={t("audit.targetIdAriaLabel")}
            />
          </span>
        </label>
        <output className="admin-assets-toolbar__summary" aria-label={t("audit.rangeSummaryAriaLabel")} aria-live="polite">
          <span>{rangeLabel}</span>
          <span aria-hidden="true">/</span>
          <span>{t("audit.totalCount", { count: state.pagination?.total ?? 0 })}</span>
        </output>
        <CompactPager
          hasPrev={Boolean(state.pagination) && state.pagination.offset > 0}
          hasNext={state.pagination?.nextOffset != null}
          disabled={loading}
          previousLabel={t("audit.previousPage")}
          nextLabel={t("audit.nextPage")}
          onPrev={() => page(Math.max(0, state.pagination.offset - PAGE_SIZE))}
          onNext={() => page(state.pagination.nextOffset)}
        />
      </div>

      <fieldset className="admin-assets-filters admin-audit-filters">
        <legend className="sr-only">{t("audit.filtersAriaLabel")}</legend>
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
        <div className="admin-assets-filters__grid admin-audit-filters__grid">
          <FilterSelect label={t("audit.actionLabel")} value={filters.action} onChange={(value) => updateFilter("action", value)}>
            <option value="">{t("audit.allActions")}</option>
            {ACTIONS.map((action) => <option key={action}>{action}</option>)}
          </FilterSelect>
          <FilterSelect label={t("audit.targetTypeLabel")} value={filters.targetType} onChange={(value) => updateFilter("targetType", value)}>
            <option value="">{t("audit.allTargets")}</option>
            {TARGET_TYPES.map((type) => <option key={type} value={type}>{t(`audit.targetType.${type}`)}</option>)}
          </FilterSelect>
          <FilterSelect label={t("audit.resultLabel")} value={filters.success} onChange={(value) => updateFilter("success", value)}>
            <option value="">{t("audit.allResults")}</option>
            <option value="true">{t("audit.success")}</option>
            <option value="false">{t("audit.failure")}</option>
          </FilterSelect>
          <FilterTextInput
            label={t("audit.actorEmailLabel")}
            value={actorEmailInput}
            onChange={(value) => handleTextFilterChange("actorEmail", value, setActorEmailInput)}
            placeholder={t("audit.actorEmailPlaceholder")}
          />
          <FilterTextInput
            label={t("audit.organizationIdLabel")}
            value={organizationIdInput}
            onChange={(value) => handleTextFilterChange("organizationId", value, setOrganizationIdInput)}
            placeholder={t("audit.organizationIdPlaceholder")}
          />
        </div>
      </fieldset>

      {loading && <p className="admin-muted" role="status" aria-live="polite">{t("audit.loading")}</p>}
      {!loading && state.error && <AdminError error={state.error} onDismiss={() => setState((current) => ({ ...current, error: null }))} />}
      {!loading && !state.error && state.items.length === 0 && <p className="admin-muted" role="status">{t("audit.empty")}</p>}
      {!loading && !state.error && state.items.length > 0 && (
        <DataTable
          className="admin-audit-table-wrapper"
          tableClassName="admin-assets-table admin-audit-table"
        >
          <caption className="sr-only">{t("audit.tableCaption")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("audit.colTime")}</th>
              <th scope="col">{t("audit.colAction")}</th>
              <th scope="col">{t("audit.colTarget")}</th>
              <th scope="col">{t("audit.colActor")}</th>
              <th scope="col">{t("audit.colResult")}</th>
              <th scope="col">{t("audit.colRequest")}</th>
              <th scope="col">{t("audit.colMetadata")}</th>
            </tr>
          </thead>
          <tbody>
            {state.items.map((event) => (
              <tr key={event.id}>
                <td className="admin-audit-time" title={formatFullDate(i18n.language, event.timestamp)}>{formatCompactDate(i18n.language, event.timestamp)}</td>
                <td><code className="admin-audit-code">{event.action}</code></td>
                <td className="admin-audit-target">
                  <span>{event.targetType}</span>
                  <code title={event.targetId ?? "-"}>{event.targetId ?? "-"}</code>
                </td>
                <td className="admin-audit-actor" title={event.actor}>{event.actor}</td>
                <td><StatusBadge status={event.success ? "SUCCESS" : "FAILURE"} /></td>
                <td><code className="admin-audit-request" title={event.requestId}>{event.requestId}</code></td>
                <td className="admin-audit-metadata">
                  <MetadataCell metadata={event.metadata} onOpen={() => setSelectedMetadataEvent(event)} />
                </td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}

      {selectedMetadataEvent && (
        <Modal
          title={t("audit.metadataDialogTitle")}
          size="wide"
          className="admin-audit-metadata-dialog"
          onClose={() => setSelectedMetadataEvent(null)}
        >
          <dl className="admin-audit-metadata-summary">
            <div>
              <dt>{t("audit.colAction")}</dt>
              <dd><code>{selectedMetadataEvent.action}</code></dd>
            </div>
            <div>
              <dt>{t("audit.colActor")}</dt>
              <dd title={selectedMetadataEvent.actor}>{selectedMetadataEvent.actor}</dd>
            </div>
            <div>
              <dt>{t("audit.colRequest")}</dt>
              <dd><code>{selectedMetadataEvent.requestId}</code></dd>
            </div>
          </dl>
          <pre className="admin-audit-metadata-json">
            {JSON.stringify(selectedMetadataEvent.metadata, null, 2)}
          </pre>
        </Modal>
      )}
    </section>
  );
}

function FilterSelect({ label, value, onChange, children }) {
  return (
    <label className="admin-assets-filter-field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {children}
      </select>
    </label>
  );
}

function FilterTextInput({ label, value, onChange, placeholder }) {
  return (
    <label className="admin-assets-filter-field">
      <span>{label}</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} />
    </label>
  );
}

function MetadataCell({ metadata, onOpen }) {
  const { t } = useTranslation("admin");
  const isEmpty = !metadata || Object.keys(metadata).length === 0;
  if (isEmpty) return <span className="admin-muted">{"{}"}</span>;
  const compact = formatMetadata(metadata);
  return (
    <button
      type="button"
      className="admin-link-button admin-audit-metadata-trigger"
      aria-haspopup="dialog"
      aria-label={t("audit.viewMetadata")}
      title={t("audit.viewMetadata")}
      onClick={onOpen}
    >
      <Eye size={13} aria-hidden="true" />
      <span>{compact.slice(0, 40) + (compact.length > 40 ? "…" : "")}</span>
    </button>
  );
}

function parseFilters(search) {
  const params = new URLSearchParams(search);
  return {
    action: params.get("action") ?? "",
    targetType: params.get("targetType") ?? "",
    targetId: params.get("targetId") ?? "",
    actorUserId: params.get("actorUserId") ?? "",
    actorEmail: params.get("actorEmail") ?? "",
    organizationId: params.get("organizationId") ?? "",
    success: params.get("success") ?? "",
    offset: params.get("offset") ?? "0",
  };
}

function countActiveFilters(filters) {
  return ["action", "targetType", "targetId", "actorUserId", "actorEmail", "organizationId", "success"].filter((key) => Boolean(filters[key])).length;
}

function formatRange(t, pagination, itemCount) {
  if (!pagination || pagination.total === 0) return t("audit.zeroResults");
  const start = pagination.offset + 1;
  const end = Math.min(pagination.offset + itemCount, pagination.total);
  return `${start}–${end}`;
}

function formatCompactDate(language, value) {
  if (!value) return "-";
  const date = new Date(value);
  return `${date.toLocaleDateString(language)} ${date.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
}

function formatFullDate(language, value) {
  return value ? new Date(value).toLocaleString(language) : "-";
}

function formatMetadata(value) {
  if (!value || Object.keys(value).length === 0) return "{}";
  return JSON.stringify(value);
}
