import { useEffect, useState } from "react";
import { Link } from "react-router";

import { accountApi, CUSTOMER_SESSION_CHANGED_EVENT } from "../../account/accountApi.js";

export function PublicAccountNav({ api = accountApi, labels }) {
  const [state, setState] = useState(() => ({
    status: api.hasCustomerSessionHint() ? "loading" : "ready",
    capabilities: null,
    me: null,
  }));

  useEffect(() => {
    let active = true;
    function refresh() {
      // Do not turn ordinary public browsing into an account-auth probe. A
      // successful customer login emits a same-tab event after storing the
      // non-sensitive hint, then this API call becomes authoritative.
      if (!api.hasCustomerSessionHint()) {
        if (active) setState({ status: "ready", capabilities: null, me: null });
        return;
      }
      api.boot()
        .then(({ capabilities, me }) => {
          if (active) setState({ status: "ready", capabilities, me });
        })
        .catch(() => {
          if (active) setState({ status: "ready", capabilities: null, me: null });
        });
    }
    refresh();
    globalThis.addEventListener?.(CUSTOMER_SESSION_CHANGED_EVENT, refresh);
    return () => {
      active = false;
      globalThis.removeEventListener?.(CUSTOMER_SESSION_CHANGED_EVENT, refresh);
    };
  }, [api]);

  if (!state.me?.user || state.me.user.accountType !== "CUSTOMER") {
    return <Link className="public-account-link" to="/account/login">{labels.login}</Link>;
  }

  const items = accountMenuItems(state.capabilities, labels);
  async function logout() {
    await api.logout().catch(() => {});
    setState({ status: "ready", capabilities: null, me: null });
  }

  return (
    <details className="public-account-menu" onKeyDown={(event) => {
      if (event.key === "Escape") event.currentTarget.removeAttribute("open");
    }}>
      <summary>{labels.account}</summary>
      <div className="public-account-menu__items">
        {items.map((item) => <Link key={item.to} to={item.to}>{item.label}</Link>)}
        <button type="button" onClick={logout}>{labels.logout}</button>
      </div>
    </details>
  );
}

function accountMenuItems(capabilities, labels) {
  const items = [];
  if (capabilities?.accountProfileEnabled) items.push({ to: "/account/profile", label: labels.profile });
  if (capabilities?.accountProfileEnabled) items.push({ to: "/account/security", label: labels.security });
  if (capabilities?.accountLibraryEnabled) items.push({ to: "/account/favorites", label: labels.favorites });
  if (capabilities?.accountHistoryEnabled) items.push({ to: "/account/recently-viewed", label: labels.history });
  if (capabilities?.customerCommunityEnabled) items.push({ to: "/account/community", label: labels.community });
  if (capabilities?.accountProfileEnabled && capabilities?.accountHistoryEnabled) items.push({ to: "/account/privacy", label: labels.privacy });
  return items;
}
