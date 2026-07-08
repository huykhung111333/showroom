import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  createOrganization,
  createUser,
  loadOrganizations,
  loadUsers,
  setOrganizationEnabled,
  setUserEnabled,
} from "./adminApi";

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
      .catch((err) => { if (active) setError(err.message ?? "Failed to load"); })
      .finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [loader, adminApiKey, reloadKey]);

  return { items, error, loading: !loaded, refresh, setError };
}

export function OrganizationsPage({ adminApiKey }) {
  const { t } = useTranslation("admin");
  const { items, error, loading, refresh, setError } = useList(loadOrganizations, adminApiKey);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleCreate(event) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await createOrganization({ name: name.trim() }, adminApiKey);
      setName("");
      await refresh();
    } catch (err) {
      setError(err.message ?? t("accounts.createFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(org) {
    setBusy(true);
    try {
      await setOrganizationEnabled(org.id, org.status === "DISABLED", adminApiKey);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-page">
      <h1>{t("accounts.organizationsTitle")}</h1>
      {error && <p className="admin-error" role="alert">{error}</p>}

      <form className="admin-inline-form" onSubmit={handleCreate}>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t("accounts.orgNamePlaceholder")}
          aria-label={t("accounts.orgName")}
        />
        <button type="submit" disabled={busy || !name.trim()}>{t("accounts.createOrg")}</button>
      </form>

      {loading ? (
        <p className="admin-muted">{t("routeLoading.default")}</p>
      ) : (
        <table className="admin-table">
          <thead>
            <tr>
              <th>{t("accounts.orgName")}</th>
              <th>{t("accounts.slug")}</th>
              <th>{t("accounts.status")}</th>
              <th aria-label={t("accounts.actions")} />
            </tr>
          </thead>
          <tbody>
            {items.map((org) => (
              <tr key={org.id}>
                <td>{org.name}</td>
                <td>{org.slug}</td>
                <td>{org.status}</td>
                <td>
                  <button type="button" onClick={() => toggle(org)} disabled={busy}>
                    {org.status === "DISABLED" ? t("accounts.enable") : t("accounts.disable")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const EMPTY_USER = { email: "", displayName: "", temporaryPassword: "", organizationId: "", organizationRole: "ORG_EDITOR" };

export function UsersPage({ adminApiKey, me }) {
  const { t } = useTranslation("admin");
  const { items, error, loading, refresh, setError } = useList(loadUsers, adminApiKey);
  const [orgs, setOrgs] = useState([]);
  const [form, setForm] = useState(EMPTY_USER);
  const [busy, setBusy] = useState(false);
  const isSystemManager = (me?.permissions ?? []).includes("system.users.manage");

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
      };
      await createUser(payload, adminApiKey);
      setForm(EMPTY_USER);
      await refresh();
    } catch (err) {
      setError(err.message ?? t("accounts.createFailed"));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(user) {
    setBusy(true);
    try {
      await setUserEnabled(user.id, user.status === "DISABLED", adminApiKey);
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-page">
      <h1>{t("accounts.usersTitle")}</h1>
      {error && <p className="admin-error" role="alert">{error}</p>}

      <form className="admin-inline-form" onSubmit={handleCreate}>
        <input type="email" value={form.email} onChange={(e) => update("email", e.target.value)} placeholder={t("accounts.email")} aria-label={t("accounts.email")} required />
        <input type="text" value={form.displayName} onChange={(e) => update("displayName", e.target.value)} placeholder={t("accounts.displayName")} aria-label={t("accounts.displayName")} required />
        <input type="password" value={form.temporaryPassword} onChange={(e) => update("temporaryPassword", e.target.value)} placeholder={t("accounts.tempPassword")} aria-label={t("accounts.tempPassword")} required />
        {isSystemManager && (
          <select value={form.organizationId} onChange={(e) => update("organizationId", e.target.value)} aria-label={t("accounts.organization")}>
            <option value="">{t("accounts.systemUser")}</option>
            {orgs.map((org) => <option key={org.id} value={org.id}>{org.name}</option>)}
          </select>
        )}
        <select value={form.organizationRole} onChange={(e) => update("organizationRole", e.target.value)} aria-label={t("accounts.role")}>
          <option value="ORG_ADMIN">ORG_ADMIN</option>
          <option value="ORG_EDITOR">ORG_EDITOR</option>
          <option value="ORG_VIEWER">ORG_VIEWER</option>
        </select>
        <button type="submit" disabled={busy}>{t("accounts.createUser")}</button>
      </form>

      {loading ? (
        <p className="admin-muted">{t("routeLoading.default")}</p>
      ) : (
        <table className="admin-table">
          <thead>
            <tr>
              <th>{t("accounts.email")}</th>
              <th>{t("accounts.displayName")}</th>
              <th>{t("accounts.organization")}</th>
              <th>{t("accounts.role")}</th>
              <th>{t("accounts.status")}</th>
              <th aria-label={t("accounts.actions")} />
            </tr>
          </thead>
          <tbody>
            {items.map((user) => (
              <tr key={user.id}>
                <td>{user.email}</td>
                <td>{user.displayName}</td>
                <td>{user.organization?.name ?? (user.systemRoles.length ? t("accounts.systemUser") : "—")}</td>
                <td>{user.organizationRole ?? user.systemRoles.join(", ") ?? "—"}</td>
                <td>{user.status}</td>
                <td>
                  <button type="button" onClick={() => toggle(user)} disabled={busy}>
                    {user.status === "DISABLED" ? t("accounts.enable") : t("accounts.disable")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
