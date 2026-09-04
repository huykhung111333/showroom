import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { PRODUCT_EDITOR_NAVIGATION_GROUPS } from "./productEditorWorkspaceContext";

export function EditorModeTabs() {
  const { t } = useTranslation("editor");
  const editorMode = useProductEditorStore((s) => s.editorMode);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);
  const setInspectorTab = useProductEditorStore((s) => s.setInspectorTab);
  const [compactMenu, setCompactMenu] = useState(null);
  if (editorMode === "preview") return null;

  const activeGroup = PRODUCT_EDITOR_NAVIGATION_GROUPS.find((group) => group.items.some((item) => item.mode === editorMode))
    ?? PRODUCT_EDITOR_NAVIGATION_GROUPS[0];
  const activeItem = activeGroup.items.find((item) => item.mode === editorMode) ?? activeGroup.items[0];
  const groupOptions = PRODUCT_EDITOR_NAVIGATION_GROUPS.map((group) => ({ id: group.id, label: t(group.labelKey) }));
  const itemOptions = activeGroup.items.map((item) => ({ id: item.mode, label: t(item.labelKey) }));

  const selectItem = (item) => {
    setEditorMode(item.mode);
    setInspectorTab(item.inspectorTab);
    setCompactMenu(null);
  };
  const selectGroup = (group) => selectItem(group.items[0]);

  return (
    <nav className="pe-workspace-nav" aria-label={t("workspaceNavigation.ariaLabel")} role="navigation">
      <div className="pe-workspace-nav__desktop">
        <div className="pe-workspace-nav__contexts" role="tablist" aria-label={t("workspaceNavigation.contextLabel")}>
          {PRODUCT_EDITOR_NAVIGATION_GROUPS.map((group) => {
            const active = group.id === activeGroup.id;
            return (
              <button
                key={group.id}
                id={`product-editor-workspace-context-${group.id}`}
                type="button"
                role="tab"
                aria-controls="product-editor-workspace-panel"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className={active ? "pe-workspace-nav__context is-active" : "pe-workspace-nav__context"}
                onClick={() => selectGroup(group)}
                onKeyDown={handleContextTabKeyDown}
              >
                {t(group.labelKey)}
              </button>
            );
          })}
        </div>
        <div className="pe-workspace-nav__section-actions">
          <span className="pe-workspace-nav__section-label">{t(activeGroup.labelKey)}</span>
          <div role="group" aria-label={t(activeGroup.labelKey)}>
            {activeGroup.items.map((item) => {
              const active = editorMode === item.mode;
              return (
                <button
                  key={item.mode}
                  type="button"
                  className={active ? "pe-workspace-nav__item is-active" : "pe-workspace-nav__item"}
                  aria-controls="product-editor-workspace-panel"
                  aria-current={active ? "page" : undefined}
                  onClick={() => selectItem(item)}
                >
                  {t(item.labelKey)}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="pe-workspace-nav__compact">
        <WorkspaceSwitcher
          className="pe-workspace-nav__compact-switcher--workspace"
          ariaLabel={t("workspaceNavigation.contextLabel")}
          buttonLabel={t("workspaceNavigation.contextSwitcher", { workspace: t(activeGroup.labelKey) })}
          categoryLabel={t("workspaceNavigation.contextLabel")}
          menuId="product-editor-workspace-context-menu"
          onSelect={(groupId) => selectGroup(PRODUCT_EDITOR_NAVIGATION_GROUPS.find((group) => group.id === groupId) ?? activeGroup)}
          onToggle={() => setCompactMenu((menu) => menu === "workspace" ? null : "workspace")}
          open={compactMenu === "workspace"}
          options={groupOptions}
          value={activeGroup.id}
        />
        <WorkspaceSwitcher
          className="pe-workspace-nav__compact-switcher--section"
          ariaLabel={t("workspaceNavigation.sectionLabel")}
          buttonLabel={t("workspaceNavigation.sectionSwitcher", { section: t(activeItem.labelKey) })}
          categoryLabel={t("workspaceNavigation.sectionLabel")}
          menuId="product-editor-workspace-section-menu"
          onSelect={(mode) => selectItem(activeGroup.items.find((item) => item.mode === mode) ?? activeItem)}
          onToggle={() => setCompactMenu((menu) => menu === "section" ? null : "section")}
          open={compactMenu === "section"}
          options={itemOptions}
          value={activeItem.mode}
        />
      </div>
    </nav>
  );
}

function WorkspaceSwitcher({ ariaLabel, buttonLabel, categoryLabel, className, menuId, onSelect, onToggle, open, options, value }) {
  const currentOption = options.find((option) => option.id === value);
  return (
    <div className={`pe-workspace-nav__compact-switcher ${className}`}>
      <button
        type="button"
        className="pe-workspace-nav__compact-switcher__trigger"
        aria-controls={menuId}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={buttonLabel}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            onToggle();
          }
        }}
      >
        <span className="pe-workspace-nav__compact-value">
          <small>{categoryLabel}</small>
          <strong>{currentOption?.label}</strong>
        </span>
      </button>
      {open && (
        <div id={menuId} className="pe-workspace-nav__compact-menu" role="menu" aria-label={ariaLabel}>
          {options.map((option) => {
            const active = option.id === value;
            return (
              <button key={option.id} type="button" role="menuitem" className={active ? "is-active" : undefined} aria-current={active ? "page" : undefined} onClick={() => onSelect(option.id)}>
                {option.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function handleContextTabKeyDown(event) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = [...event.currentTarget.parentElement.querySelectorAll('[role="tab"]:not(:disabled)')];
  if (tabs.length === 0) return;
  event.preventDefault();
  const currentIndex = Math.max(0, tabs.indexOf(event.currentTarget));
  const nextIndex = event.key === "Home"
    ? 0
    : event.key === "End"
      ? tabs.length - 1
      : event.key === "ArrowRight"
        ? (currentIndex + 1) % tabs.length
        : (currentIndex - 1 + tabs.length) % tabs.length;
  tabs[nextIndex].focus();
  tabs[nextIndex].click();
}
