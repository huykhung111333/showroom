// Shared structural shell for full-height Admin resource lists.  The caller
// supplies its existing toolbar, optional filter area, and results surface so
// each resource keeps its own controls and table columns.
export function AdminListWorkspace({ className = "", filtersOpen = false, toolbar, filters, children }) {
  return (
    <div className={`admin-list-workspace${filtersOpen ? " is-filters-open" : ""}${className ? ` ${className}` : ""}`}>
      {toolbar}
      {filtersOpen && filters}
      {children}
    </div>
  );
}
