import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Filter, Search } from "lucide-react";
import { loadAuditEvents } from "./adminApi";
import { AdminError, StatusBadge } from "./AdminCommon";

const ACTIONS = [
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

const TARGET_TYPES = ["Asset", "Product", "Environment", "Showroom"];
const PAGE_SIZE = 100;

export function AuditPage({ adminApiKey, search, onNavigate }) {
  const filters = useMemo(() => parseFilters(search), [search]);
  const requestKey = search;
  const [state, setState] = useState({ items: [], pagination: null, loadedKey: null, error: null });
  const [targetIdInput, setTargetIdInput] = useState(filters.targetId);
  const [expandedMetadata, setExpandedMetadata] = useState({});
  const debounceRef = useRef(null);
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
    setTargetIdInput(value);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => updateFilter("targetId", value), 300);
  }

  function clearFilters() {
    setTargetIdInput("");
    onNavigate("/admin/audit-events");
  }

  function page(offset) {
    const params = new URLSearchParams(search);
    if (offset > 0) params.set("offset", String(offset));
    else params.delete("offset");
    onNavigate(`/admin/audit-events${params.size ? `?${params}` : ""}`);
  }

  const rangeLabel = formatRange(state.pagination, state.items.length);

  return (
    <section className="admin-card admin-assets-card admin-audit-card">
      <div className="admin-assets-topbar admin-audit-topbar">
        <label className="admin-assets-toolbar__search">
          <span className="admin-assets-searchbox">
            <Search size={15} />
            <input
              className="admin-list-search admin-assets-toolbar__search-input"
              value={targetIdInput}
              onChange={(event) => handleTargetIdChange(event.target.value)}
              placeholder="Exact target ID"
              aria-label="Target ID"
            />
          </span>
        </label>
        <div className="admin-assets-toolbar__summary" aria-label="Audit range summary">
          <span>{rangeLabel}</span>
          <span>{state.pagination?.total ?? 0} total</span>
        </div>
        <div className="admin-audit-pager">
          <button
            type="button"
            className="admin-assets-button admin-assets-button--icon"
            aria-label="Previous audit page"
            title="Previous audit page"
            disabled={loading || !state.pagination || state.pagination.offset === 0}
            onClick={() => page(Math.max(0, state.pagination.offset - PAGE_SIZE))}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            className="admin-assets-button admin-assets-button--icon"
            aria-label="Next audit page"
            title="Next audit page"
            disabled={loading || state.pagination?.nextOffset == null}
            onClick={() => page(state.pagination.nextOffset)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      <div className="admin-assets-filters admin-audit-filters" aria-label="Audit filters">
        <div className="admin-assets-filters__header">
          <span><Filter size={14} /> Filters</span>
          <strong>{activeFilterCount} active</strong>
          <button
            type="button"
            className="admin-assets-filters__clear"
            disabled={activeFilterCount === 0}
            onClick={clearFilters}
          >
            Clear
          </button>
        </div>
        <div className="admin-assets-filters__grid admin-audit-filters__grid">
          <FilterSelect label="Action" value={filters.action} onChange={(value) => updateFilter("action", value)}>
            <option value="">All actions</option>
            {ACTIONS.map((action) => <option key={action}>{action}</option>)}
          </FilterSelect>
          <FilterSelect label="Target type" value={filters.targetType} onChange={(value) => updateFilter("targetType", value)}>
            <option value="">All targets</option>
            {TARGET_TYPES.map((type) => <option key={type}>{type}</option>)}
          </FilterSelect>
          <FilterSelect label="Result" value={filters.success} onChange={(value) => updateFilter("success", value)}>
            <option value="">All results</option>
            <option value="true">Success</option>
            <option value="false">Failure</option>
          </FilterSelect>
        </div>
      </div>

      {loading && <p className="admin-muted">Loading audit events...</p>}
      {!loading && state.error && <AdminError error={state.error} />}
      {!loading && !state.error && state.items.length === 0 && <p className="admin-muted">No audit events found.</p>}
      {!loading && !state.error && state.items.length > 0 && (
        <div className="admin-table-wrapper admin-audit-table-wrapper">
          <table className="admin-table admin-assets-table admin-audit-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Action</th>
                <th>Target</th>
                <th>Actor</th>
                <th>Result</th>
                <th>Request</th>
                <th>Metadata</th>
              </tr>
            </thead>
            <tbody>
              {state.items.map((event) => (
                <tr key={event.id}>
                  <td className="admin-audit-time" title={formatFullDate(event.timestamp)}>{formatCompactDate(event.timestamp)}</td>
                  <td><code className="admin-audit-code">{event.action}</code></td>
                  <td className="admin-audit-target">
                    <span>{event.targetType}</span>
                    <code title={event.targetId ?? "-"}>{event.targetId ?? "-"}</code>
                  </td>
                  <td className="admin-audit-actor" title={event.actor}>{event.actor}</td>
                  <td><StatusBadge status={event.success ? "SUCCESS" : "FAILURE"} /></td>
                  <td><code className="admin-audit-request" title={event.requestId}>{event.requestId}</code></td>
                  <td className="admin-audit-metadata">
                    <MetadataCell metadata={event.metadata} expanded={Boolean(expandedMetadata[event.id])} onToggle={() => setExpandedMetadata((current) => ({ ...current, [event.id]: !current[event.id] }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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

function MetadataCell({ metadata, expanded, onToggle }) {
  const isEmpty = !metadata || Object.keys(metadata).length === 0;
  if (isEmpty) return <span className="admin-muted">{"{}"}</span>;
  const compact = formatMetadata(metadata);
  return (
    <div>
      <button
        type="button"
        className="admin-link-button"
        style={{ fontSize: "inherit", textAlign: "left" }}
        title={expanded ? "Collapse metadata" : "Expand metadata"}
        onClick={onToggle}
      >
        {expanded ? "▾" : "▸"} {expanded ? "hide" : compact.slice(0, 40) + (compact.length > 40 ? "…" : "")}
      </button>
      {expanded && (
        <pre style={{ margin: "0.35rem 0 0", fontSize: "0.72rem", whiteSpace: "pre-wrap", wordBreak: "break-all", background: "var(--adm-surface-2, #f5f5f5)", padding: "0.4rem 0.5rem", borderRadius: "4px" }}>
          {JSON.stringify(metadata, null, 2)}
        </pre>
      )}
    </div>
  );
}

function parseFilters(search) {
  const params = new URLSearchParams(search);
  return {
    action: params.get("action") ?? "",
    targetType: params.get("targetType") ?? "",
    targetId: params.get("targetId") ?? "",
    success: params.get("success") ?? "",
    offset: params.get("offset") ?? "0",
  };
}

function countActiveFilters(filters) {
  return ["action", "targetType", "targetId", "success"].filter((key) => Boolean(filters[key])).length;
}

function formatRange(pagination, itemCount) {
  if (!pagination || pagination.total === 0) return "0 results";
  const start = pagination.offset + 1;
  const end = Math.min(pagination.offset + itemCount, pagination.total);
  return `${start}-${end}`;
}

function formatCompactDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
}

function formatFullDate(value) {
  return value ? new Date(value).toLocaleString() : "-";
}

function formatMetadata(value) {
  if (!value || Object.keys(value).length === 0) return "{}";
  return JSON.stringify(value);
}
