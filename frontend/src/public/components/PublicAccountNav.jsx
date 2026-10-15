import { useEffect, useRef, useState } from "react";
import {
  Clock3,
  Globe2,
  Heart,
  LockKeyhole,
  LogOut,
  ShieldCheck,
  UserRound,
  UsersRound,
} from "lucide-react";
import { accountApi } from "../../account/accountApi.js";
import { LanguageSwitcher } from "../../i18n/LanguageSwitcher.jsx";

export function PublicAccountNav({ api = accountApi, labels }) {
  const menuRef = useRef(null);
  const [state, setState] = useState(() => ({
    capabilities: null,
    me: null,
  }));

  useEffect(() => {
    let active = true;
    function refresh() {
      if (!api.hasCustomerSessionHint()) {
        if (active) setState({ capabilities: null, me: null });
        return;
      }
      api.boot()
        .then(({ capabilities, me }) => {
          if (active) setState({ capabilities, me });
        })
        .catch(() => {
          if (active) setState({ capabilities: null, me: null });
        });
    }
    refresh();
    return () => {
      active = false;
    };
  }, [api]);

  useEffect(() => {
    function closeWhenClickingOutside(event) {
      const menu = menuRef.current;
      if (menu?.open && !menuRef.current?.contains(event.target)) menu.removeAttribute("open");
    }
    document.addEventListener("pointerdown", closeWhenClickingOutside);
    return () => document.removeEventListener("pointerdown", closeWhenClickingOutside);
  }, []);

  if (!state.me?.user || state.me.user.accountType !== "CUSTOMER") {
    return <><LanguageSwitcher /><a className="public-account-link" href="/account/login">{labels.login}</a></>;
  }

  const { accountItems, privacyItem } = accountMenuItems(state.capabilities, labels);
  const PrivacyIcon = privacyItem?.icon;
  const user = state.me.user;
  async function logout() {
    await api.logout().catch(() => {});
    setState({ capabilities: null, me: null });
  }

  return (
    <details ref={menuRef} className="public-account-menu" onKeyDown={(event) => {
      if (event.key === "Escape") event.currentTarget.removeAttribute("open");
    }}>
      <summary aria-label={`${labels.account}: ${user.displayName || user.email}`}>
        <AccountAvatar user={user} />
      </summary>
      <div className="public-account-menu__items">
        <div className="public-account-menu__identity">
          <AccountAvatar user={user} />
          <span>
            <strong>{user.displayName || user.email}</strong>
            <small>{user.email}</small>
          </span>
        </div>
        <nav aria-label={labels.account}>
          {accountItems.map((item) => {
            const Icon = item.icon;
            return <a key={item.to} href={item.to}><Icon className="public-account-menu__item-icon" aria-hidden="true" size={17} /><span>{item.label}</span></a>;
          })}
        </nav>
        <div className="public-account-menu__preferences">
          <div className="public-account-menu__language">
            <Globe2 className="public-account-menu__item-icon" aria-hidden="true" size={17} />
            <span>{labels.language}</span>
            <LanguageSwitcher />
          </div>
          {privacyItem && <a href={privacyItem.to}><PrivacyIcon className="public-account-menu__item-icon" aria-hidden="true" size={17} /><span>{privacyItem.label}</span></a>}
        </div>
        <div className="public-account-menu__footer">
          <button type="button" onClick={logout}><LogOut className="public-account-menu__item-icon" aria-hidden="true" size={17} /><span>{labels.logout}</span></button>
        </div>
      </div>
    </details>
  );
}

function accountMenuItems(capabilities, labels) {
  const accountItems = [];
  if (capabilities?.accountProfileEnabled) accountItems.push({ to: "/account/profile", label: labels.profile, icon: UserRound });
  if (capabilities?.accountProfileEnabled) accountItems.push({ to: "/account/security", label: labels.security, icon: LockKeyhole });
  if (capabilities?.accountLibraryEnabled) accountItems.push({ to: "/account/favorites", label: labels.favorites, icon: Heart });
  if (capabilities?.accountHistoryEnabled) accountItems.push({ to: "/account/recently-viewed", label: labels.history, icon: Clock3 });
  if (capabilities?.customerCommunityEnabled) accountItems.push({ to: "/account/community", label: labels.community, icon: UsersRound });
  const privacyItem = capabilities?.accountProfileEnabled && capabilities?.accountHistoryEnabled
    ? { to: "/account/privacy", label: labels.privacy, icon: ShieldCheck }
    : null;
  return { accountItems, privacyItem };
}

function AccountAvatar({ user }) {
  const initials = avatarInitials(user.displayName || user.email);
  return (
    <span className="public-account-menu__avatar" aria-hidden="true">
      {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : initials}
    </span>
  );
}

function avatarInitials(value) {
  return String(value ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toLocaleUpperCase() || "U";
}
