// Thin composable wrapper standardizing the existing `.admin-table-wrapper` /
// `.admin-table` markup already hand-rolled per screen (ProductListPage,
// AssetPages, …) so Phase 4 rebuilds share one shell instead of reimplementing
// it. Column headers/rows stay caller-defined (they already vary — SortableHeader
// vs plain <th>, per-resource row shape) rather than a rigid columns[] API this
// codebase has no adopted usage to design against yet.
export function DataTable({ children, isEmpty, emptyState, className = "", tableClassName = "" }) {
  if (isEmpty) return emptyState ?? null;
  return (
    <div className={`admin-table-wrapper${className ? ` ${className}` : ""}`}>
      <table className={`admin-table${tableClassName ? ` ${tableClassName}` : ""}`}>{children}</table>
    </div>
  );
}
