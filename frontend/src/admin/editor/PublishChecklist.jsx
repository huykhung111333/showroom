import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";

export function PublishChecklist() {
  const { t } = useTranslation("editor");
  const checklist = useProductEditorStore((s) => s.checklist);
  const checklistValidating = useProductEditorStore((s) => s.checklistValidating);

  if (!checklist) {
    return <p className="pe-muted" role="status">{t("publishChecklist.validating")}</p>;
  }

  const { valid, errors, warnings } = checklist;

  return (
    <div className="pe-checklist" aria-busy={checklistValidating}>
      <h3 className="pe-panel-title">{t("publishChecklist.title")}</h3>
      {checklistValidating && <p className="pe-muted pe-checklist-refreshing" role="status">{t("publishChecklist.checkingLatest")}</p>}
      {valid
        ? <p className="pe-success">{t("publishChecklist.readyToPublish")}</p>
        : <p className="pe-error-summary">{t("publishChecklist.issuesMustBeResolved", { count: errors.length })}</p>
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
