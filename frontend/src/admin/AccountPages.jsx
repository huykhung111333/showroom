import { useCallback, useEffect, useRef, useState } from "react";
import { Ban, Building2, CheckCircle2, Filter, Pencil, Plus, Search, Users as UsersIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  createOrganization,
  createUser,
  loadOrganizations,
  loadUsers,
  setOrganizationEnabled,
  setUserEnabled,
  updateUser,
} from "./adminApi";
import { buildListUrl, parseListParams } from "./adminListUrlParams.js";
import {
  AdminError,
  CompactPager,
  ConfirmDialog,
  EmptyState,
  FieldError,
  getFieldError,
  Modal,
  SortableHeader,
  StatusBadge,
  useFocusFirstFieldError,
  useToast,
} from "./AdminCommon";
import { ActionMenu } from "./primitives/ActionMenu.jsx";
import { DataTable } from "./primitives/DataTable.jsx";
import { FormField } from "./primitives/FormField.jsx";
import { PageHeader } from "./primitives/PageHeader.jsx";

const SYSTEM_ROLE_OPTIONS = ["SYSTEM_ADMIN", "SYSTEM_EDITOR"];
const ORG_ROLE_OPTIONS = ["ORG_ADMIN", "ORG_EDITOR", "ORG_VIEWER"];
const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

function toggleInArray(list, value) {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function SystemRoleCheckboxes({ selected, onChange, label, showLegend = false }) {
  return (
    <fieldset className="admin-inline-checkbox-group" aria-label={label}>
      {showLegend && <legend>{label}</legend>}
      {SYSTEM_ROLE_OPTIONS.map((role) => (
        <label key={role}>
          <input
            type="checkbox"
            checked={selected.includes(role)}
            onChange={() => onChange(toggleInArray(selected, role))}
          />
          {role}
        </label>
      ))}
    </fieldset>
  );
}

function FilterSelect({ label, value, options, onChange }) {
  return (
    <label className="admin-assets-filter-field">
      <span>{label}</span>
      <select className="admin-select" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
    </label>
  );
}

// URL-driven server list: refetches whenever `params` (status/q/sort/order/
// offset — all sourced from the URL search string) or an explicit refresh()
// change. Mirrors ProductListPage/AuditPage's pagination architecture so
// Organizations/Users share the same back-button and deep-link behavior.
function useList(loader, adminApiKey, params) {
  const [state, setState] = useState({ items: [], total: 0, loadedKey: null, error: null });
  const [reloadKey, setReloadKey] = useState(0);
  const refresh = useCallback(() => setReloadKey((k) => k + 1), []);
  const paramsKey = JSON.stringify(params);

  useEffect(() => {
    const controller = new AbortController();
    loader(adminApiKey, { ...params, signal: controller.signal })
      .then((res) => setState({ items: res.data ?? [], total: res.total ?? 0, loadedKey: paramsKey, error: null }))
      .catch((err) => {
        if (err.name !== "AbortError") setState((current) => ({ ...current, error: err, loadedKey: paramsKey }));
      });
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- paramsKey (derived from params) is the real dependency; params itself is a fresh object every render
  }, [adminApiKey, paramsKey, reloadKey]);

  return {
    items: state.items,
    total: state.total,
    error: state.error,
    loading: state.loadedKey !== paramsKey,
    refresh,
    setError: (err) => setState((current) => ({ ...current, error: err })),
  };
}

export function OrganizationsPage({ adminApiKey, search, onNavigate }) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [disableTarget, setDisableTarget] = useState(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);

  const { status: statusFilter, q, sort: sortKey, order: sortOrder, offset } = parseListParams(search, { statusDefault: "ALL" });
  const [queryInput, setQueryInput] = useState(q);
  const [queryInputSyncedTo, setQueryInputSyncedTo] = useState(q);

  if (q !== queryInputSyncedTo) {
    setQueryInputSyncedTo(q);
    setQueryInput(q);
  }

  const { items, total, error, loading, refresh, setError } = useList(loadOrganizations, adminApiKey, {
    ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
    ...(q ? { q } : {}),
    ...(sortKey ? { sort: sortKey, order: sortOrder } : {}),
    limit: PAGE_SIZE,
    offset,
  });

  function navigateWith(updates) {
    onNavigate(buildListUrl("/admin/organizations", search, updates));
  }

  useEffect(() => {
    if (queryInput === q) return undefined;
    const timer = setTimeout(() => navigateWith({ q: queryInput }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when the debounced value or the URL's own q changes
  }, [queryInput, q]);

  function toggleSort(column) {
    if (sortKey !== column) return navigateWith({ sort: column, order: "asc" });
    if (sortOrder === "asc") return navigateWith({ sort: column, order: "desc" });
    return navigateWith({ sort: "", order: "" });
  }

  function paginate(newOffset) {
    navigateWith({ offset: newOffset > 0 ? String(newOffset) : "" });
  }

  const sortState = { key: sortKey || null, direction: sortOrder };
  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_SIZE < total;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + items.length, total);
  const activeFilterCount = statusFilter !== "ALL" ? 1 : 0;

  function clearFilters() {
    onNavigate("/admin/organizations");
  }

  async function handleCreate(name) {
    setBusy(true);
    setCreateError(null);
    try {
      await createOrganization({ name: name.trim() }, adminApiKey);
      toast?.(t("accounts.orgCreatedToast", { name: name.trim() }));
      setShowCreateDialog(false);
      await refresh();
    } catch (err) {
      setCreateError(err);
    } finally {
      setBusy(false);
    }
  }

  async function setEnabled(org, enabled) {
    setBusy(true);
    try {
      await setOrganizationEnabled(org.id, enabled, adminApiKey);
      toast?.(t(enabled ? "accounts.orgEnabledToast" : "accounts.orgDisabledToast", { name: org.name }));
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function handleToggle(org) {
    if (org.status === "DISABLED") setEnabled(org, true);
    else setDisableTarget(org);
  }

  const isEmpty = !loading && !error && total === 0 && activeFilterCount === 0 && !q;

  return (
    <section className="admin-list-page">
      {disableTarget && (
        <ConfirmDialog
          title={t("accounts.disableOrgTitle")}
          description={t("accounts.disableOrgDesc", { name: disableTarget.name })}
          confirmLabel={t("accounts.disable")}
          confirmVariant="danger"
          onConfirm={() => { const target = disableTarget; setDisableTarget(null); setEnabled(target, false); }}
          onCancel={() => setDisableTarget(null)}
        />
      )}

      {showCreateDialog && (
        <CreateOrganizationDialog
          creating={busy}
          error={createError}
          onConfirm={handleCreate}
          onCancel={() => setShowCreateDialog(false)}
        />
      )}

      <PageHeader
        actions={
          <button
            type="button"
            className="admin-assets-button admin-assets-button--primary"
            aria-label={t("accounts.createOrg")}
            title={t("accounts.createOrg")}
            onClick={() => setShowCreateDialog(true)}
          >
            <Plus size={14} />
            <span className="admin-assets-button__label">{t("accounts.createOrg")}</span>
          </button>
        }
      />

      {error && <AdminError error={error} />}
      {loading && <p className="admin-muted">{t("routeLoading.default")}</p>}

      {isEmpty && (
        <EmptyState
          icon={Building2}
          title={t("accounts.emptyOrganizations")}
          action={
            <button type="button" className="admin-assets-button admin-assets-button--primary" onClick={() => setShowCreateDialog(true)}>
              <Plus size={14} />
              {t("accounts.createOrg")}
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
                  placeholder={t("accounts.orgName")}
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                />
              </span>
            </label>
            <div className="admin-assets-toolbar__summary" aria-label={t("products.paginationSummaryAriaLabel")}>
              <span>{t("pagination.rangeOfTotal", { ns: "common", start: rangeStart, end: rangeEnd, total })}</span>
            </div>
            <CompactPager
              hasPrev={hasPrev}
              hasNext={hasNext}
              disabled={loading}
              onPrev={() => paginate(Math.max(0, offset - PAGE_SIZE))}
              onNext={() => paginate(offset + PAGE_SIZE)}
            />
          </div>

          <section className="admin-assets-filters" aria-label={t("accounts.orgFiltersAriaLabel")}>
            <div className="admin-assets-filters__header">
              <span><Filter size={14} /> {t("products.filtersHeading")}</span>
              <strong>{t("products.activeFiltersCount", { count: activeFilterCount })}</strong>
              <button type="button" className="admin-assets-filters__clear" disabled={activeFilterCount === 0} onClick={clearFilters}>
                {t("products.clearFilters")}
              </button>
            </div>
            <div className="admin-assets-filters__grid">
              <FilterSelect
                label={t("accounts.status")}
                value={statusFilter}
                options={[
                  { value: "ALL", label: t("publishReviews.allStatuses") },
                  { value: "ACTIVE", label: t("status.ACTIVE", { ns: "common" }) },
                  { value: "DISABLED", label: t("status.DISABLED", { ns: "common" }) },
                ]}
                onChange={(value) => navigateWith({ status: value === "ALL" ? "" : value })}
              />
            </div>
          </section>

          {items.length === 0 && <p className="admin-muted">{t("accounts.emptyOrganizations")}</p>}
          {items.length > 0 && (
            <DataTable tableClassName="admin-assets-table admin-organizations-table">
              <thead>
                <tr>
                  <SortableHeader label={t("accounts.orgName")} column="name" sort={sortState} onToggle={toggleSort} />
                  <SortableHeader label={t("accounts.slug")} column="slug" sort={sortState} onToggle={toggleSort} />
                  <SortableHeader label={t("accounts.status")} column="status" sort={sortState} onToggle={toggleSort} />
                  <th aria-label={t("accounts.actions")} />
                </tr>
              </thead>
              <tbody>
                {items.map((org) => (
                  <tr key={org.id} className="admin-assets-row">
                    <td>{org.name}</td>
                    <td>{org.slug}</td>
                    <td><StatusBadge status={org.status} /></td>
                    <td className="admin-row-actions">
                      <button
                        type="button"
                        className={`admin-assets-button ${org.status === "DISABLED" ? "admin-assets-button--primary" : "admin-assets-button--danger"}`}
                        onClick={() => handleToggle(org)}
                        disabled={busy}
                      >
                        {org.status === "DISABLED" ? t("accounts.enable") : t("accounts.disable")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
        </>
      )}
    </section>
  );
}

function CreateOrganizationDialog({ creating, error, onConfirm, onCancel }) {
  const { t } = useTranslation("admin");
  const [name, setName] = useState("");
  const trimmed = name.trim();
  const nameRef = useRef(null);
  useFocusFirstFieldError(error, [{ field: "name", ref: nameRef }]);

  function handleSubmit(event) {
    event.preventDefault();
    if (!trimmed || creating) return;
    onConfirm(trimmed);
  }

  return (
    <Modal title={t("accounts.createOrg")} size="sm" onClose={onCancel} dismissable={!creating}>
      <form onSubmit={handleSubmit}>
        <FormField label={t("accounts.orgName")} error={getFieldError(error, "name")}>
          <input
            ref={nameRef}
            type="text"
            value={name}
            autoFocus
            placeholder={t("accounts.orgNamePlaceholder")}
            onChange={(e) => setName(e.target.value)}
          />
        </FormField>
        {error && <AdminError error={error} />}
        <div className="admin-dialog-actions">
          <button type="button" onClick={onCancel} disabled={creating}>{t("actions.cancel", { ns: "common" })}</button>
          <button type="submit" disabled={!trimmed || creating}>{t("accounts.createOrg")}</button>
        </div>
      </form>
    </Modal>
  );
}

const EMPTY_USER = {
  email: "",
  displayName: "",
  temporaryPassword: "",
  organizationId: "",
  organizationRole: "ORG_EDITOR",
  systemRoles: ["SYSTEM_EDITOR"],
};

export function UsersPage({ adminApiKey, me, search, onNavigate }) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const [orgs, setOrgs] = useState([]);
  const [busy, setBusy] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState(null);
  const [disableTarget, setDisableTarget] = useState(null);
  const isSystemManager = (me?.permissions ?? []).includes("system.users.manage");

  const { status: statusFilter, q, sort: sortKey, order: sortOrder, offset } = parseListParams(search, { statusDefault: "ALL" });
  const [queryInput, setQueryInput] = useState(q);
  const [queryInputSyncedTo, setQueryInputSyncedTo] = useState(q);

  if (q !== queryInputSyncedTo) {
    setQueryInputSyncedTo(q);
    setQueryInput(q);
  }

  const { items, total, error, loading, refresh, setError } = useList(loadUsers, adminApiKey, {
    ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
    ...(q ? { q } : {}),
    ...(sortKey ? { sort: sortKey, order: sortOrder } : {}),
    limit: PAGE_SIZE,
    offset,
  });

  function navigateWith(updates) {
    onNavigate(buildListUrl("/admin/users", search, updates));
  }

  useEffect(() => {
    if (queryInput === q) return undefined;
    const timer = setTimeout(() => navigateWith({ q: queryInput }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only re-run when the debounced value or the URL's own q changes
  }, [queryInput, q]);

  function toggleSort(column) {
    if (sortKey !== column) return navigateWith({ sort: column, order: "asc" });
    if (sortOrder === "asc") return navigateWith({ sort: column, order: "desc" });
    return navigateWith({ sort: "", order: "" });
  }

  function paginate(newOffset) {
    navigateWith({ offset: newOffset > 0 ? String(newOffset) : "" });
  }

  const sortState = { key: sortKey || null, direction: sortOrder };
  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_SIZE < total;
  const rangeStart = total === 0 ? 0 : offset + 1;
  const rangeEnd = Math.min(offset + items.length, total);
  const activeFilterCount = statusFilter !== "ALL" ? 1 : 0;

  function clearFilters() {
    onNavigate("/admin/users");
  }

  useEffect(() => {
    if (!isSystemManager) return;
    loadOrganizations(adminApiKey, { limit: 200 }).then((res) => setOrgs(res.data ?? [])).catch(() => {});
  }, [adminApiKey, isSystemManager]);

  async function handleCreate(payload) {
    setCreateBusy(true);
    setCreateError(null);
    try {
      await createUser(payload, adminApiKey);
      toast?.(t("accounts.userCreatedToast", { email: payload.email }));
      setShowCreateDialog(false);
      await refresh();
    } catch (err) {
      setCreateError(err);
    } finally {
      setCreateBusy(false);
    }
  }

  async function setEnabled(user, enabled) {
    setBusy(true);
    try {
      await setUserEnabled(user.id, enabled, adminApiKey);
      toast?.(t(enabled ? "accounts.userEnabledToast" : "accounts.userDisabledToast", { email: user.email }));
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  function handleToggle(user) {
    if (user.status === "DISABLED") setEnabled(user, true);
    else setDisableTarget(user);
  }

  async function saveEdit(payload) {
    const user = editTarget;
    setEditBusy(true);
    setEditError(null);
    try {
      await updateUser(user.id, payload, adminApiKey);
      toast?.(t("accounts.userUpdatedToast", { email: user.email }));
      setEditTarget(null);
      await refresh();
    } catch (err) {
      setEditError(err);
    } finally {
      setEditBusy(false);
    }
  }

  const isEmpty = !loading && !error && total === 0 && activeFilterCount === 0 && !q;

  return (
    <section className="admin-list-page">
      {disableTarget && (
        <ConfirmDialog
          title={t("accounts.disableUserTitle")}
          description={t("accounts.disableUserDesc", { name: disableTarget.email })}
          confirmLabel={t("accounts.disable")}
          confirmVariant="danger"
          onConfirm={() => { const target = disableTarget; setDisableTarget(null); setEnabled(target, false); }}
          onCancel={() => setDisableTarget(null)}
        />
      )}

      {showCreateDialog && (
        <CreateUserDialog
          isSystemManager={isSystemManager}
          orgs={orgs}
          me={me}
          creating={createBusy}
          error={createError}
          onConfirm={handleCreate}
          onCancel={() => setShowCreateDialog(false)}
        />
      )}

      {editTarget && (
        <EditUserDialog
          user={editTarget}
          isSystemManager={isSystemManager}
          saving={editBusy}
          error={editError}
          onConfirm={saveEdit}
          onCancel={() => setEditTarget(null)}
        />
      )}

      <PageHeader
        actions={
          <button
            type="button"
            className="admin-assets-button admin-assets-button--primary"
            aria-label={t("accounts.createUser")}
            title={t("accounts.createUser")}
            onClick={() => setShowCreateDialog(true)}
          >
            <Plus size={14} />
            <span className="admin-assets-button__label">{t("accounts.createUser")}</span>
          </button>
        }
      />

      {error && <AdminError error={error} />}
      {loading && <p className="admin-muted">{t("routeLoading.default")}</p>}

      {isEmpty && (
        <EmptyState
          icon={UsersIcon}
          title={t("accounts.emptyUsers")}
          action={
            <button type="button" className="admin-assets-button admin-assets-button--primary" onClick={() => setShowCreateDialog(true)}>
              <Plus size={14} />
              {t("accounts.createUser")}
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
                  placeholder={t("accounts.email")}
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                />
              </span>
            </label>
            <div className="admin-assets-toolbar__summary" aria-label={t("products.paginationSummaryAriaLabel")}>
              <span>{t("pagination.rangeOfTotal", { ns: "common", start: rangeStart, end: rangeEnd, total })}</span>
            </div>
            <CompactPager
              hasPrev={hasPrev}
              hasNext={hasNext}
              disabled={loading}
              onPrev={() => paginate(Math.max(0, offset - PAGE_SIZE))}
              onNext={() => paginate(offset + PAGE_SIZE)}
            />
          </div>

          <section className="admin-assets-filters" aria-label={t("accounts.userFiltersAriaLabel")}>
            <div className="admin-assets-filters__header">
              <span><Filter size={14} /> {t("products.filtersHeading")}</span>
              <strong>{t("products.activeFiltersCount", { count: activeFilterCount })}</strong>
              <button type="button" className="admin-assets-filters__clear" disabled={activeFilterCount === 0} onClick={clearFilters}>
                {t("products.clearFilters")}
              </button>
            </div>
            <div className="admin-assets-filters__grid">
              <FilterSelect
                label={t("accounts.status")}
                value={statusFilter}
                options={[
                  { value: "ALL", label: t("publishReviews.allStatuses") },
                  { value: "ACTIVE", label: t("status.ACTIVE", { ns: "common" }) },
                  { value: "LOCKED", label: t("status.LOCKED", { ns: "common" }) },
                  { value: "DISABLED", label: t("status.DISABLED", { ns: "common" }) },
                ]}
                onChange={(value) => navigateWith({ status: value === "ALL" ? "" : value })}
              />
            </div>
          </section>

          {items.length === 0 && <p className="admin-muted">{t("accounts.emptyUsers")}</p>}
          {items.length > 0 && (
            <DataTable tableClassName="admin-assets-table admin-users-table">
              <thead>
                <tr>
                  <SortableHeader label={t("accounts.email")} column="email" sort={sortState} onToggle={toggleSort} />
                  <SortableHeader label={t("accounts.displayName")} column="displayName" sort={sortState} onToggle={toggleSort} />
                  <th>{t("accounts.organization")}</th>
                  <th>{t("accounts.role")}</th>
                  <SortableHeader label={t("accounts.status")} column="status" sort={sortState} onToggle={toggleSort} />
                  <th aria-label={t("actions.actionsColumnLabel", { ns: "common" })} />
                </tr>
              </thead>
              <tbody>
                {items.map((user) => (
                  <tr key={user.id} className="admin-assets-row">
                    <td>{user.email}</td>
                    <td>{user.displayName}</td>
                    <td>{user.organization?.name ?? (user.systemRoles.length ? t("accounts.systemUser") : "—")}</td>
                    <td>{user.organizationRole ?? (user.systemRoles.join(", ") || "—")}</td>
                    <td><StatusBadge status={user.status} /></td>
                    <td className="admin-row-actions admin-row-actions--icon">
                      <button
                        type="button"
                        className="admin-assets-button admin-assets-button--primary admin-assets-button--icon"
                        aria-label={t("accounts.edit")}
                        title={t("accounts.edit")}
                        onClick={() => setEditTarget(user)}
                        disabled={busy}
                      >
                        <Pencil size={14} />
                      </button>
                      <ActionMenu
                        items={[
                          {
                            key: "toggle-status",
                            label: user.status === "DISABLED" ? t("accounts.enable") : t("accounts.disable"),
                            icon: user.status === "DISABLED" ? CheckCircle2 : Ban,
                            danger: user.status !== "DISABLED",
                            disabled: busy,
                            onSelect: () => handleToggle(user),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )}
        </>
      )}
    </section>
  );
}

function CreateUserDialog({ isSystemManager, orgs, me, creating, error, onConfirm, onCancel }) {
  const { t } = useTranslation("admin");
  const [form, setForm] = useState(EMPTY_USER);
  const emailRef = useRef(null);
  const displayNameRef = useRef(null);
  const passwordRef = useRef(null);
  const organizationIdRef = useRef(null);
  const organizationRoleRef = useRef(null);
  useFocusFirstFieldError(error, [
    { field: "email", ref: emailRef },
    { field: "displayName", ref: displayNameRef },
    { field: "temporaryPassword", ref: passwordRef },
    { field: "organizationId", ref: organizationIdRef },
    { field: "organizationRole", ref: organizationRoleRef },
  ]);

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function updateOrganization(nextOrganizationId) {
    setForm((prev) => ({
      ...prev,
      organizationId: nextOrganizationId,
      systemRoles: nextOrganizationId ? [] : ["SYSTEM_EDITOR"],
    }));
  }

  function updateSystemRoles(nextRoles) {
    setForm((prev) => ({
      ...prev,
      systemRoles: nextRoles,
      organizationId: nextRoles.length ? "" : prev.organizationId,
    }));
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (creating) return;
    const organizationId = isSystemManager ? form.organizationId : me.organization?.id;
    onConfirm({
      email: form.email.trim(),
      displayName: form.displayName.trim(),
      temporaryPassword: form.temporaryPassword,
      ...(organizationId ? { organizationId, organizationRole: form.organizationRole } : {}),
      ...(isSystemManager && form.systemRoles.length ? { systemRoles: form.systemRoles } : {}),
    });
  }

  return (
    <Modal title={t("accounts.createUser")} size="sm" onClose={onCancel} dismissable={!creating}>
      <form onSubmit={handleSubmit}>
        <div style={{ display: "grid", gap: "0.75rem", marginBottom: "0.75rem" }}>
          <FormField label={t("accounts.email")} error={getFieldError(error, "email")}>
            <input ref={emailRef} type="email" value={form.email} autoFocus onChange={(e) => update("email", e.target.value)} required />
          </FormField>
          <FormField label={t("accounts.displayName")} error={getFieldError(error, "displayName")}>
            <input ref={displayNameRef} type="text" value={form.displayName} onChange={(e) => update("displayName", e.target.value)} required />
          </FormField>
          <FormField label={t("accounts.tempPassword")} error={getFieldError(error, "temporaryPassword")}>
            <input ref={passwordRef} type="password" value={form.temporaryPassword} onChange={(e) => update("temporaryPassword", e.target.value)} required />
          </FormField>
          {isSystemManager && (
            <FormField label={t("accounts.organization")} error={getFieldError(error, "organizationId")}>
              <select ref={organizationIdRef} className="admin-select" value={form.organizationId} onChange={(e) => updateOrganization(e.target.value)}>
                <option value="">{t("accounts.systemUser")}</option>
                {orgs.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
              </select>
            </FormField>
          )}
          <FormField label={t("accounts.role")} error={getFieldError(error, "organizationRole")}>
            <select ref={organizationRoleRef} className="admin-select" value={form.organizationRole} onChange={(e) => update("organizationRole", e.target.value)}>
              {ORG_ROLE_OPTIONS.map((role) => <option key={role} value={role}>{role}</option>)}
            </select>
          </FormField>
          {isSystemManager && (
            <div>
              <SystemRoleCheckboxes
                selected={form.systemRoles}
                onChange={updateSystemRoles}
                label={t("accounts.systemRoles")}
                showLegend
              />
              <FieldError error={getFieldError(error, "systemRoles")} />
            </div>
          )}
        </div>
        {error && <AdminError error={error} />}
        <div className="admin-dialog-actions">
          <button type="button" onClick={onCancel} disabled={creating}>{t("actions.cancel", { ns: "common" })}</button>
          <button type="submit" disabled={creating}>{creating ? t("products.creating") : t("accounts.createUser")}</button>
        </div>
      </form>
    </Modal>
  );
}

function EditUserDialog({ user, isSystemManager, saving, error, onConfirm, onCancel }) {
  const { t } = useTranslation("admin");
  const [displayName, setDisplayName] = useState(user.displayName);
  const [organizationRole, setOrganizationRole] = useState(user.organizationRole ?? "");
  const [systemRoles, setSystemRoles] = useState(user.systemRoles ?? []);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const displayNameRef = useRef(null);
  const organizationRoleRef = useRef(null);
  useFocusFirstFieldError(error, [
    { field: "displayName", ref: displayNameRef },
    { field: "organizationRole", ref: organizationRoleRef },
  ]);

  const isDirty =
    displayName !== user.displayName ||
    organizationRole !== (user.organizationRole ?? "") ||
    systemRoles.join(",") !== (user.systemRoles ?? []).join(",");

  function requestClose() {
    if (isDirty) setShowDiscardConfirm(true);
    else onCancel();
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    const payload = { displayName: displayName.trim() };
    if (user.organizationRole) payload.organizationRole = organizationRole;
    if (isSystemManager) payload.systemRoles = systemRoles;
    onConfirm(payload);
  }

  return (
    <>
      {showDiscardConfirm && (
        <ConfirmDialog
          title={t("accounts.discardDialogTitle")}
          description={t("accounts.discardDialogDesc")}
          confirmLabel={t("accounts.discardConfirm")}
          confirmVariant="danger"
          onConfirm={() => { setShowDiscardConfirm(false); onCancel(); }}
          onCancel={() => setShowDiscardConfirm(false)}
        />
      )}
      <Modal title={t("accounts.editUserDialogTitle", { email: user.email })} size="sm" onClose={requestClose} dismissable={!saving}>
        <form onSubmit={handleSubmit}>
          <div style={{ display: "grid", gap: "0.75rem", marginBottom: "0.75rem" }}>
            <FormField label={t("accounts.displayName")} error={getFieldError(error, "displayName")}>
              <input ref={displayNameRef} type="text" value={displayName} autoFocus onChange={(e) => setDisplayName(e.target.value)} />
            </FormField>
            {user.organizationRole && (
              <FormField label={t("accounts.role")} error={getFieldError(error, "organizationRole")}>
                <select ref={organizationRoleRef} className="admin-select" value={organizationRole} onChange={(e) => setOrganizationRole(e.target.value)}>
                  {ORG_ROLE_OPTIONS.map((role) => <option key={role} value={role}>{role}</option>)}
                </select>
              </FormField>
            )}
            {isSystemManager && (
              <div>
                <SystemRoleCheckboxes selected={systemRoles} onChange={setSystemRoles} label={t("accounts.systemRoles")} showLegend />
                <FieldError error={getFieldError(error, "systemRoles")} />
              </div>
            )}
          </div>
          {error && <AdminError error={error} />}
          <div className="admin-dialog-actions">
            <button type="button" onClick={requestClose} disabled={saving}>{t("actions.cancel", { ns: "common" })}</button>
            <button type="submit" disabled={saving}>{saving ? t("assets.saving") : t("accounts.save")}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}
