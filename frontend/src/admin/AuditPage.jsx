import { useEffect, useMemo, useState } from "react";
import { loadAuditEvents } from "./adminApi";
import { AdminError } from "./AdminCommon";

const ACTIONS = [
  "upload.create",
  "upload.complete",
  "upload.cancel",
  "asset.delete",
  "asset.replace",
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
const PAGE_SIZE = 25;

export function AuditPage({ adminApiKey, search, onNavigate }) {
  const filters = useMemo(() => parseFilters(search), [search]);
  const requestKey = search;
  const [state, setState] = useState({ items: [], pagination: null, loadedKey: null, error: null });
  const loading = state.loadedKey !== requestKey;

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

  function page(offset) {
    const params = new URLSearchParams(search);
    if (offset > 0) params.set("offset", String(offset));
    else params.delete("offset");
    onNavigate(`/admin/audit-events${params.size ? `?${params}` : ""}`);
  }

  return <section className="admin-card">
    <div className="admin-card-header"><div><h2>Audit Events</h2><p>Read-only history of important Admin mutations.</p></div></div>
    <div className="admin-section-actions">
      <label><span>Action</span><select value={filters.action} onChange={(event) => updateFilter("action", event.target.value)}><option value="">All actions</option>{ACTIONS.map((action) => <option key={action}>{action}</option>)}</select></label>
      <label><span>Target type</span><select value={filters.targetType} onChange={(event) => updateFilter("targetType", event.target.value)}><option value="">All targets</option>{["Asset", "Product", "Environment", "Showroom"].map((type) => <option key={type}>{type}</option>)}</select></label>
      <label><span>Target ID</span><input value={filters.targetId} onChange={(event) => updateFilter("targetId", event.target.value)} placeholder="Exact ID" /></label>
      <label><span>Result</span><select value={filters.success} onChange={(event) => updateFilter("success", event.target.value)}><option value="">All results</option><option value="true">Success</option><option value="false">Failure</option></select></label>
    </div>
    {loading && <p className="admin-muted">Loading audit events...</p>}
    {!loading && state.error && <AdminError error={state.error} />}
    {!loading && !state.error && state.items.length === 0 && <p className="admin-muted">No audit events found.</p>}
    {!loading && !state.error && state.items.length > 0 && <div className="admin-table-wrapper"><table className="admin-table"><thead><tr><th>Timestamp</th><th>Action</th><th>Target</th><th>Actor</th><th>Result</th><th>Request ID</th><th>Metadata</th></tr></thead><tbody>{state.items.map((event) => <tr key={event.id}><td>{formatDate(event.timestamp)}</td><td><code>{event.action}</code></td><td>{event.targetType}: <code>{event.targetId ?? "-"}</code></td><td>{event.actor}</td><td><span className={`admin-status admin-status-${event.success ? "ready" : "invalid"}`}>{event.success ? "SUCCESS" : "FAILURE"}</span></td><td><code>{event.requestId}</code></td><td><pre className="admin-json-output">{JSON.stringify(event.metadata ?? {}, null, 2)}</pre></td></tr>)}</tbody></table></div>}
    {!loading && state.pagination?.total > 0 && <div className="admin-row-actions"><button type="button" disabled={state.pagination.offset === 0} onClick={() => page(Math.max(0, state.pagination.offset - PAGE_SIZE))}>Previous</button><span className="admin-muted">{state.pagination.offset + 1}-{Math.min(state.pagination.offset + state.items.length, state.pagination.total)} of {state.pagination.total}</span><button type="button" disabled={state.pagination.nextOffset == null} onClick={() => page(state.pagination.nextOffset)}>Next</button></div>}
  </section>;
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

function formatDate(value) {
  return value ? new Date(value).toLocaleString() : "-";
}
