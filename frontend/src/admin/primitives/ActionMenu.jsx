import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MoreVertical } from "lucide-react";
import { nextMenuItemIndex } from "./actionMenuNavigation.js";

// Row overflow menu — per docs/DECISIONS.md, each row
// shows at most one primary CTA; secondary actions live here. `items` is
// `{ key?, label, icon?, danger?, disabled?, onSelect }[]`.
export function ActionMenu({ label, items }) {
  const { t } = useTranslation("common");
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);
  const triggerRef = useRef(null);
  const itemRefs = useRef([]);
  // Tracks whether the previous render was open, so the focus-management
  // effect below can tell "just closed" (return focus to the trigger) apart
  // from "mounted already closed" (do nothing — mounting must never steal
  // focus just because an ActionMenu exists on the page).
  const wasOpenRef = useRef(false);
  const disabledFlags = items.map((item) => Boolean(item.disabled));

  useEffect(() => {
    if (!open) return undefined;
    function handlePointerDown(event) {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      // A disabled button is never focusable — a menu whose first item (or
      // every item) is disabled must not try to move focus onto it, or focus
      // silently stays on the trigger with no way to tell why.
      const firstEnabledIndex = disabledFlags.findIndex((disabled) => !disabled);
      if (firstEnabledIndex >= 0) itemRefs.current[firstEnabledIndex]?.focus();
    } else if (wasOpenRef.current) {
      triggerRef.current?.focus();
    }
    wasOpenRef.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- disabledFlags is derived fresh from items every render; only `open` transitions matter here
  }, [open]);

  function handleTriggerKeyDown(event) {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setOpen(true);
    }
  }

  // Bound on the container (not just the popover) so Escape/Arrow/Home/End
  // still work when every item is disabled and focus therefore never left
  // the trigger button after opening.
  function handleMenuKeyDown(event) {
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = itemRefs.current.findIndex((el) => el === document.activeElement);
    const next = nextMenuItemIndex(currentIndex, event.key, items.length, disabledFlags);
    if (next >= 0) itemRefs.current[next]?.focus();
  }

  return (
    <div className="admin-action-menu" ref={containerRef} onKeyDown={handleMenuKeyDown}>
      <button
        type="button"
        ref={triggerRef}
        className="admin-action-menu__trigger"
        aria-label={label ?? t("actions.moreActions")}
        title={label ?? t("actions.moreActions")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={handleTriggerKeyDown}
      >
        <MoreVertical size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="admin-action-menu__popover" role="menu">
          {items.map((item, index) => (
            item.href ? (
            <a
              key={item.key ?? item.label}
              ref={(el) => { itemRefs.current[index] = el; }}
              role="menuitem"
              className={`admin-action-menu__item${item.danger ? " admin-action-menu__item--danger" : ""}`}
              href={item.href}
              target={item.target ?? "_blank"}
              rel={item.rel ?? "noreferrer"}
              onClick={() => setOpen(false)}
            >
              {item.icon && <item.icon size={14} aria-hidden="true" />}
              <span>{item.label}</span>
            </a>
            ) : (
            <button
              key={item.key ?? item.label}
              ref={(el) => { itemRefs.current[index] = el; }}
              type="button"
              role="menuitem"
              className={`admin-action-menu__item${item.danger ? " admin-action-menu__item--danger" : ""}`}
              disabled={item.disabled}
              onClick={() => { setOpen(false); item.onSelect?.(); }}
            >
              {item.icon && <item.icon size={14} aria-hidden="true" />}
              <span>{item.label}</span>
            </button>
            )
          ))}
        </div>
      )}
    </div>
  );
}
