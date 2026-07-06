export function EditorSection({ children, className = "" }) {
  return (
    <section className={["pe-editor-section", className].filter(Boolean).join(" ")}>
      {children}
    </section>
  );
}

export function EditorSectionHeader({ actions = null, children, meta = null }) {
  return (
    <div className="pe-editor-section-header">
      <div className="pe-editor-section-title-wrap">
        <h3 className="pe-panel-title">{children}</h3>
        {meta ? <span className="pe-editor-section-meta">{meta}</span> : null}
      </div>
      {actions ? <div className="pe-editor-action-row">{actions}</div> : null}
    </div>
  );
}

export function EditorActionRow({ children, className = "" }) {
  return (
    <div className={["pe-editor-action-row", className].filter(Boolean).join(" ")}>
      {children}
    </div>
  );
}
