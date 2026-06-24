export function EditorLayout({ center, header, leftSidebar, preview = false, rightPanel }) {
  return (
    <div className="pe-shell">
      <div className="pe-header">{header}</div>
      <div className={`pe-body${preview ? " pe-body--preview" : ""}`}>
        <aside className="pe-sidebar-left">{leftSidebar}</aside>
        <main className="pe-center">{center}</main>
        {!preview && <aside className="pe-sidebar-right">{rightPanel}</aside>}
      </div>
    </div>
  );
}
