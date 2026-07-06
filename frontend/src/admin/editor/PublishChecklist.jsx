import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function PublishChecklist() {
  const checklist = useProductEditorStore((s) => s.checklist);
  const checklistValidating = useProductEditorStore((s) => s.checklistValidating);

  if (!checklist) {
    return <p className="pe-muted" role="status">Validating...</p>;
  }

  const { valid, errors, warnings } = checklist;

  return (
    <div className="pe-checklist" aria-busy={checklistValidating}>
      <h3 className="pe-panel-title">Publish Checklist</h3>
      {checklistValidating && <p className="pe-muted pe-checklist-refreshing" role="status">Checking latest draft...</p>}
      {valid
        ? <p className="pe-success">Ready to publish</p>
        : <p className="pe-error-summary">{errors.length} issue{errors.length !== 1 ? "s" : ""} must be resolved</p>
      }
      {errors.length > 0 && (
        <ul className="pe-checklist-errors">
          {errors.map((e, index) => (
            <li key={`${e.code}-${e.field ?? "field"}-${index}`} className="pe-checklist-item pe-checklist-item--error">
              <span className="pe-checklist-icon">x</span>
              {e.message}
            </li>
          ))}
        </ul>
      )}
      {warnings.length > 0 && (
        <ul className="pe-checklist-warnings">
          {warnings.map((w, index) => (
            <li key={`${w.code}-${w.field ?? "field"}-${index}`} className="pe-checklist-item pe-checklist-item--warning">
              <span className="pe-checklist-icon">!</span>
              {w.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
