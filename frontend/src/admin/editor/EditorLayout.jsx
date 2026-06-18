export function EditorLayout({ header, leftSidebar, center, rightPanel }) {
  return (
    <div className="pe-shell">
      <div className="pe-header">{header}</div>
      <div className="pe-body">
        <aside className="pe-sidebar-left">{leftSidebar}</aside>
        <main className="pe-center">{center}</main>
        <aside className="pe-sidebar-right">{rightPanel}</aside>
      </div>
    </div>
  );
}
