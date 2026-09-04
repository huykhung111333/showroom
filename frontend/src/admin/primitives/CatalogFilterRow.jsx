import { Filter } from "lucide-react";

export function CatalogFilterRow({ id, label, activeCount, onClear, clearLabel, children, className = "" }) {
  return (
    <section id={id} className={`admin-assets-filters admin-catalog-filter-row${className ? ` ${className}` : ""}`} aria-label={label}>
      <div className="admin-catalog-filter-row__summary">
        <strong><Filter size={14} aria-hidden="true" /> {label}</strong>
        <span>{activeCount}</span>
      </div>
      <div className="admin-catalog-filter-row__controls">{children}</div>
      <button type="button" className="admin-assets-filters__clear" disabled={activeCount === 0} onClick={onClear}>
        {clearLabel}
      </button>
    </section>
  );
}
