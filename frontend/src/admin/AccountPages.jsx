import { useCallback, useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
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
import {
  AdminError,
  ConfirmDialog,
  Pagination,
  StatusBadge,
  usePagination,
  useListControls,
  useToast,
} from "./AdminCommon";

const SYSTEM_ROLE_OPTIONS = ["SYSTEM_ADMIN", "SYSTEM_EDITOR"];
const ORG_ROLE_OPTIONS = ["ORG_ADMIN", "ORG_EDITOR", "ORG_VIEWER"];
const PAGE_SIZE = 20;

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

function SortableHeader({ label, column, sort, onToggle }) {
  const { t } = useTranslation("admin");
  const active = sort.key === column;
  const direction = active ? sort.direction : null;
  return (
    <th aria-sort={direction === "asc" ? "ascending" : direction === "desc" ? "descending" : "none"}>
      <button
        type="button"
        className={`admin-table-sort${active ? " admin-table-sort--active" : ""}`}
        aria-pressed={active}
        title={active ? `${label}: ${direction}` : t("products.sortNoneTitle", { label })}
        onClick={() => onToggle(column)}
      >
        <span className="admin-table-sort__label">{label}</span>
        <span className="admin-table-sort__state">
          {direction && <span className="admin-table-sort__direction">{direction === "asc" ? "A-Z" : "Z-A"}</span>}
          {direction === "desc" ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
        </span>
      </button>
    </th>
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

function useList(loader, adminApiKey) {
  const [items, setItems] = useState([]);
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const refresh = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let active = true;
    loader(adminApiKey, { limit: 200, offset: 0 })
      .then((res) => { if (active) { setItems(res.data ?? []); setError(null); } })
      .catch((err) => { if (active) setError(err); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [loader, adminApiKey, reloadKey]);

  return { items, error, loading: !loaded, refresh, setError };
}

const ORG_LIST_OPTIONS = {
  searchFields: ["name", "slug"],
  initialFilters: { status: "ALL" },
  initialSort: { key: "name", direction: "asc" },
  filterDefs: {
    name: { sortValue: (item) => item.name ?? "" },
    slug: { sortValue: (item) => item.slug ?? "" },
    status: {
      filter: (item, value) => item.status === value,
      sortValue: (item) => item.status ?? "",
    },
  },
};

export function OrganizationsPage({ adminApiKey }) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const { items, error, loading, refresh, setError } = useList(loadOrganizations, adminApiKey);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [disableTarget, setDisableTarget] = useState(null);
  const { query, setQuery, filters, updateFilter, sort, toggleSort, filtered } = useListControls(items, ORG_LIST_OPTIONS);
  const { page, pageCount, pageItems, goTo } = usePagination(filtered, PAGE_SIZE);

  useEffect(() => { goTo(0); }, [query, filters, sort, goTo]);

  async function handleCreate(event) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await createOrganization({ name: name.trim() }, adminApiKey);
      toast?.(t("accounts.orgCreatedToast", { name: name.trim() }));
      setName("");
      await refresh();
    } catch (err) {
      setError(err);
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

  return (
    <section className="admin-card admin-assets-card admin-organizations-card">
      <h1>{t("accounts.organizationsTitle")}</h1>
      {error && <AdminError error={error} />}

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

      <form className="admin-inline-form" onSubmit={handleCreate}>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("accounts.orgNamePlaceholder")}
          aria-label={t("accounts.orgName")}
        />
        <button type="submit" className="admin-assets-button admin-assets-button--primary" disabled={busy || !name.trim()}>
          {t("accounts.createOrg")}
        </button>
      </form>

      {loading ? (
        <p className="admin-muted">{t("routeLoading.default")}</p>
      ) : (
        <>
          <section className="admin-assets-filters" aria-label={t("accounts.orgFiltersAriaLabel")}>
            <div className="admin-assets-filters__grid">
              <label className="admin-assets-filter-field">
                <span>{t("accounts.orgName")}</span>
                <input
                  className="admin-list-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <FilterSelect
                label={t("accounts.status")}
                value={filters.status}
                options={[
                  { value: "ALL", label: t("publishReviews.allStatuses") },
                  { value: "ACTIVE", label: t("status.ACTIVE", { ns: "common" }) },
                  { value: "DISABLED", label: t("status.DISABLED", { ns: "common" }) },
                ]}
                onChange={(value) => updateFilter("status", value)}
              />
            </div>
          </section>

          {items.length === 0 && <p className="admin-muted">{t("accounts.emptyOrganizations")}</p>}
          {items.length > 0 && (
            <div className="admin-table-wrapper">
              <table className="admin-table admin-assets-table">
                <thead>
                  <tr>
                    <SortableHeader label={t("accounts.orgName")} column="name" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label={t("accounts.slug")} column="slug" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label={t("accounts.status")} column="status" sort={sort} onToggle={toggleSort} />
                    <th aria-label={t("accounts.actions")} />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((org) => (
                    <tr key={org.id}>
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
              </table>
            </div>
          )}
          {filtered.length > 0 && (
            <Pagination page={page} pageCount={pageCount} total={filtered.length} pageSize={PAGE_SIZE} goTo={goTo} />
          )}
        </>
      )}
    </section>
  );
}

const EMPTY_USER = {
  email: "",
  displayName: "",
  temporaryPassword: "",
  organizationId: "",
  organizationRole: "ORG_EDITOR",
  systemRoles: [],
};

const USER_LIST_OPTIONS = {
  searchFields: ["email", "displayName"],
  initialFilters: { status: "ALL" },
  initialSort: { key: "email", direction: "asc" },
  filterDefs: {
    email: { sortValue: (item) => item.email ?? "" },
    displayName: { sortValue: (item) => item.displayName ?? "" },
    status: {
      filter: (item, value) => item.status === value,
      sortValue: (item) => item.status ?? "",
    },
  },
};

export function UsersPage({ adminApiKey, me }) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const { items, error, loading, refresh, setError } = useList(loadUsers, adminApiKey);
  const [orgs, setOrgs] = useState([]);
  const [form, setForm] = useState(EMPTY_USER);
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [disableTarget, setDisableTarget] = useState(null);
  const isSystemManager = (me?.permissions ?? []).includes("system.users.manage");
  const { query, setQuery, filters, updateFilter, sort, toggleSort, filtered } = useListControls(items, USER_LIST_OPTIONS);
  const { page, pageCount, pageItems, goTo } = usePagination(filtered, PAGE_SIZE);

  useEffect(() => { goTo(0); }, [query, filters, sort, goTo]);

  useEffect(() => {
    if (!isSystemManager) return;
    loadOrganizations(adminApiKey, { limit: 200 }).then((res) => setOrgs(res.data ?? [])).catch(() => {});
  }, [adminApiKey, isSystemManager]);

  function update(field, value) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function handleCreate(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const organizationId = isSystemManager ? form.organizationId : me.organization?.id;
      const payload = {
        email: form.email.trim(),
        displayName: form.displayName.trim(),
        temporaryPassword: form.temporaryPassword,
        ...(organizationId ? { organizationId, organizationRole: form.organizationRole } : {}),
        ...(isSystemManager && form.systemRoles.length ? { systemRoles: form.systemRoles } : {}),
      };
      await createUser(payload, adminApiKey);
      toast?.(t("accounts.userCreatedToast", { email: payload.email }));
      setForm(EMPTY_USER);
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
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

  function startEdit(user) {
    setEditingId(user.id);
    setEditForm({
      displayName: user.displayName,
      organizationRole: user.organizationRole ?? "",
      systemRoles: user.systemRoles ?? [],
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setEditForm(null);
  }

  async function saveEdit(user) {
    setBusy(true);
    setError(null);
    try {
      const payload = { displayName: editForm.displayName.trim() };
      if (user.organizationRole) payload.organizationRole = editForm.organizationRole;
      if (isSystemManager) payload.systemRoles = editForm.systemRoles;
      await updateUser(user.id, payload, adminApiKey);
      toast?.(t("accounts.userUpdatedToast", { email: user.email }));
      cancelEdit();
      await refresh();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-card admin-assets-card admin-users-card">
      <h1>{t("accounts.usersTitle")}</h1>
      {error && <AdminError error={error} />}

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

      <form className="admin-inline-form" onSubmit={handleCreate}>
        <input type="email" value={form.email} onChange={(e) => update("email", e.target.value)} placeholder={t("accounts.email")} aria-label={t("accounts.email")} required />
        <input type="text" value={form.displayName} onChange={(e) => update("displayName", e.target.value)} placeholder={t("accounts.displayName")} aria-label={t("accounts.displayName")} required />
        <input type="password" value={form.temporaryPassword} onChange={(e) => update("temporaryPassword", e.target.value)} placeholder={t("accounts.tempPassword")} aria-label={t("accounts.tempPassword")} required />
        {isSystemManager && (
          <select className="admin-select" value={form.organizationId} onChange={(e) => update("organizationId", e.target.value)} aria-label={t("accounts.organization")}>
            <option value="">{t("accounts.systemUser")}</option>
            {orgs.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
          </select>
        )}
        <select className="admin-select" value={form.organizationRole} onChange={(e) => update("organizationRole", e.target.value)} aria-label={t("accounts.role")}>
          {ORG_ROLE_OPTIONS.map((role) => <option key={role} value={role}>{role}</option>)}
        </select>
        {isSystemManager && (
          <SystemRoleCheckboxes
            selected={form.systemRoles}
            onChange={(next) => update("systemRoles", next)}
            label={t("accounts.systemRoles")}
            showLegend
          />
        )}
        <button type="submit" className="admin-assets-button admin-assets-button--primary" disabled={busy}>{t("accounts.createUser")}</button>
      </form>

      {loading ? (
        <p className="admin-muted">{t("routeLoading.default")}</p>
      ) : (
        <>
          <section className="admin-assets-filters" aria-label={t("accounts.userFiltersAriaLabel")}>
            <div className="admin-assets-filters__grid">
              <label className="admin-assets-filter-field">
                <span>{t("accounts.email")}</span>
                <input
                  className="admin-list-search"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
              <FilterSelect
                label={t("accounts.status")}
                value={filters.status}
                options={[
                  { value: "ALL", label: t("publishReviews.allStatuses") },
                  { value: "ACTIVE", label: t("status.ACTIVE", { ns: "common" }) },
                  { value: "LOCKED", label: t("status.LOCKED", { ns: "common" }) },
                  { value: "DISABLED", label: t("status.DISABLED", { ns: "common" }) },
                ]}
                onChange={(value) => updateFilter("status", value)}
              />
            </div>
          </section>

          {items.length === 0 && <p className="admin-muted">{t("accounts.emptyUsers")}</p>}
          {items.length > 0 && (
            <div className="admin-table-wrapper">
              <table className="admin-table admin-assets-table">
                <thead>
                  <tr>
                    <SortableHeader label={t("accounts.email")} column="email" sort={sort} onToggle={toggleSort} />
                    <SortableHeader label={t("accounts.displayName")} column="displayName" sort={sort} onToggle={toggleSort} />
                    <th>{t("accounts.organization")}</th>
                    <th>{t("accounts.role")}</th>
                    <SortableHeader label={t("accounts.status")} column="status" sort={sort} onToggle={toggleSort} />
                    <th aria-label={t("accounts.actions")} />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((user) => {
                    const isEditing = editingId === user.id;
                    return (
                      <tr key={user.id}>
                        <td>{user.email}</td>
                        <td>
                          {isEditing ? (
                            <input
                              type="text"
                              value={editForm.displayName}
                              onChange={(e) => setEditForm((prev) => ({ ...prev, displayName: e.target.value }))}
                              aria-label={t("accounts.displayName")}
                            />
                          ) : (
                            user.displayName
                          )}
                        </td>
                        <td>{user.organization?.name ?? (user.systemRoles.length ? t("accounts.systemUser") : "—")}</td>
                        <td>
                          {isEditing ? (
                            <>
                              {user.organizationRole && (
                                <select
                                  className="admin-select"
                                  value={editForm.organizationRole}
                                  onChange={(e) => setEditForm((prev) => ({ ...prev, organizationRole: e.target.value }))}
                                  aria-label={t("accounts.role")}
                                >
                                  {ORG_ROLE_OPTIONS.map((role) => <option key={role} value={role}>{role}</option>)}
                                </select>
                              )}
                              {isSystemManager && (
                                <SystemRoleCheckboxes
                                  selected={editForm.systemRoles}
                                  onChange={(next) => setEditForm((prev) => ({ ...prev, systemRoles: next }))}
                                  label={t("accounts.systemRoles")}
                                />
                              )}
                            </>
                          ) : (
                            user.organizationRole ?? (user.systemRoles.join(", ") || "—")
                          )}
                        </td>
                        <td><StatusBadge status={user.status} /></td>
                        <td className="admin-row-actions">
                          {isEditing ? (
                            <>
                              <button type="button" className="admin-assets-button admin-assets-button--primary" onClick={() => saveEdit(user)} disabled={busy}>{t("accounts.save")}</button>
                              <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={cancelEdit} disabled={busy}>{t("accounts.cancel")}</button>
                            </>
                          ) : (
                            <>
                              <button type="button" className="admin-assets-button admin-assets-button--ghost" onClick={() => startEdit(user)} disabled={busy}>{t("accounts.edit")}</button>
                              <button
                                type="button"
                                className={`admin-assets-button ${user.status === "DISABLED" ? "admin-assets-button--primary" : "admin-assets-button--danger"}`}
                                onClick={() => handleToggle(user)}
                                disabled={busy}
                              >
                                {user.status === "DISABLED" ? t("accounts.enable") : t("accounts.disable")}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {filtered.length > 0 && (
            <Pagination page={page} pageCount={pageCount} total={filtered.length} pageSize={PAGE_SIZE} goTo={goTo} />
          )}
        </>
      )}
    </section>
  );
}
