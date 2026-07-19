import { useEffect, useRef, useState } from "react";
import { ChevronRight, ShieldCheck, UserRound } from "lucide-react";

import { avatarInitials } from "../account/profileApi.js";

const MENU_ITEMS = [
  { kind: "profile", href: "/admin/profile", icon: UserRound },
  { kind: "security", href: "/admin/profile/security", icon: ShieldCheck },
];

export function AdminProfileMenu({ currentRoute, onNavigate, profileLabel, securityLabel, user }) {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const labels = { profile: profileLabel, security: securityLabel };
  const displayName = user?.displayName || user?.username || user?.email || profileLabel;

  useEffect(() => {
    function closeOnOutsidePointer(event) {
      if (!rootRef.current?.contains(event.target)) setIsOpen(false);
    }
    function closeOnEscape(event) {
      if (event.key === "Escape") {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  function navigateTo(href) {
    setIsOpen(false);
    onNavigate(href);
  }

  return (
    <div className="admin-profile-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="admin-profile-menu__trigger"
        aria-expanded={isOpen}
        aria-haspopup="menu"
        aria-label={`${profileLabel}: ${displayName}`}
        onClick={() => setIsOpen((open) => !open)}
      >
        <Avatar user={user} displayName={displayName} />
        <span className="admin-profile-menu__identity">
          <strong>{displayName}</strong>
          <small>{user?.email}</small>
        </span>
        <ChevronRight className="admin-profile-menu__chevron" aria-hidden="true" />
      </button>

      {isOpen && (
        <div className="admin-profile-menu__popover" role="menu" aria-label={profileLabel}>
          {MENU_ITEMS.map(({ kind, href, icon: Icon }) => {
            const active = currentRoute === kind;
            return (
              <button
                key={href}
                type="button"
                role="menuitem"
                className={active ? "admin-profile-menu__item admin-profile-menu__item--active" : "admin-profile-menu__item"}
                onClick={() => navigateTo(href)}
                aria-current={active ? "page" : undefined}
              >
                <Icon aria-hidden="true" />
                <span>{labels[kind]}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Avatar({ displayName, user }) {
  if (user?.avatarUrl) {
    return <img className="admin-profile-menu__avatar" src={user.avatarUrl} alt="" />;
  }
  return <span className="admin-profile-menu__avatar admin-profile-menu__avatar--initials" aria-hidden="true">{avatarInitials(displayName)}</span>;
}
