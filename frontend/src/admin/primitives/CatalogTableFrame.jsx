import { DataTable } from "./DataTable.jsx";

export function CatalogTableFrame({ children, className = "", tableClassName = "", isEmpty, emptyState }) {
  return (
    <DataTable
      className={`admin-catalog-table-frame${className ? ` ${className}` : ""}`}
      tableClassName={`admin-catalog-table${tableClassName ? ` ${tableClassName}` : ""}`}
      isEmpty={isEmpty}
      emptyState={emptyState}
    >
      {children}
    </DataTable>
  );
}

export function CatalogTableLoadingRows({ columns, rows = 8 }) {
  return Array.from({ length: rows }, (_, index) => (
    <tr key={`catalog-loading-${index}`} className="admin-catalog-table__loading-row" aria-hidden="true">
      <td colSpan={columns}><span className="admin-catalog-table__loading-bar" /></td>
    </tr>
  ));
}
