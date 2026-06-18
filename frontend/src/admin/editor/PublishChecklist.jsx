import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function PublishChecklist() {
  const checklist = useProductEditorStore((s) => s.checklist);

  if (!checklist) {
    return <p className="pe-muted">Validating…</p>;
  }

  const { valid, errors, warnings } = checklist;

  return (
    <div className="pe-checklist">
      <h3 className="pe-panel-title">Publish Checklist</h3>
      {valid
        ? <p className="pe-success">Ready to publish</p>
        : <p className="pe-error-summary">{errors.length} issue{errors.length !== 1 ? "s" : ""} must be resolved</p>
      }
      {errors.length > 0 && (
        <ul className="pe-checklist-errors">
          {errors.map((e) => (
            <li key={e.code} className="pe-checklist-item pe-checklist-item--error">
              <span className="pe-checklist-icon">✗</span>
              {e.message}
            </li>
          ))}
        </ul>
      )}
      {warnings.length > 0 && (
        <ul className="pe-checklist-warnings">
          {warnings.map((w) => (
            <li key={w.code} className="pe-checklist-item pe-checklist-item--warning">
              <span className="pe-checklist-icon">⚠</span>
              {w.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
