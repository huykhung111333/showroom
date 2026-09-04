// Composition-only catalog toolbar. Each resource provides its own controls,
// preserving domain-specific actions while the list shell remains geometrically
// identical across routes.
export function CatalogListToolbar({ children, label, className = "" }) {
  return (
    <div className={`admin-assets-topbar admin-list-toolbar admin-catalog-toolbar${className ? ` ${className}` : ""}`} role="region" aria-label={label}>
      {children}
    </div>
  );
}

export function CatalogListContext({ children }) {
  return <div className="admin-list-catalog-context" aria-live="polite">{children}</div>;
}

export function CatalogViewModeSwitch({ label, value, onChange, modes }) {
  return (
    <div className="admin-list-view-switcher" role="group" aria-label={label}>
      {modes.map(({ value: mode, label: modeLabel, Icon }) => (
        <button
          key={mode}
          type="button"
          className={`admin-list-view-switcher__button${value === mode ? " is-active" : ""}`}
          aria-label={modeLabel}
          title={modeLabel}
          aria-pressed={value === mode}
          onClick={() => onChange(mode)}
        >
          <Icon size={15} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
