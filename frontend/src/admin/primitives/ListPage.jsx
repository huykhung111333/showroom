// Thin section wrapper for list screens: a consistent outer container plus a
// header slot. Loading/error/empty/filter ordering stays with the caller —
// that sequencing already varies per resource (see ProductListPage) and
// forcing one order here before any screen has adopted it would be guessing
// at a shape Phase 4 hasn't validated yet.
export function ListPage({ header, children, className = "" }) {
  return (
    <section className={`admin-list-page${className ? ` ${className}` : ""}`}>
      {header}
      {children}
    </section>
  );
}
