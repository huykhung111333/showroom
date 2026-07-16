import { useTranslation } from "react-i18next";
import { useProductEditorStore } from "../../stores/useProductEditorStore";
import { resolveChecklistAction } from "./publishChecklistActions.js";

export function PublishChecklist() {
  const { t } = useTranslation("editor");
  const checklist = useProductEditorStore((s) => s.checklist);
  const checklistValidating = useProductEditorStore((s) => s.checklistValidating);
  const setEditorMode = useProductEditorStore((s) => s.setEditorMode);
  const setInspectorTab = useProductEditorStore((s) => s.setInspectorTab);
  const requestEditorFocus = useProductEditorStore((s) => s.requestEditorFocus);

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
      <ChecklistItems issues={errors} severity="error" marker="x" fixLabel={t("publishChecklist.fixIssue")} onFix={fixIssue} />
      <ChecklistItems issues={warnings} severity="warning" marker="!" fixLabel={t("publishChecklist.fixIssue")} onFix={fixIssue} />
    </div>
  );

  function fixIssue(action) {
    if (action.mode) setEditorMode(action.mode);
    if (action.inspectorTab) setInspectorTab(action.inspectorTab);
    if (action.focusTarget) requestEditorFocus(action.focusTarget);
  }
}

function ChecklistItems({ issues, severity, marker, fixLabel, onFix }) {
  if (issues.length === 0) return null;
  return (
    <ul className={`pe-checklist-${severity === "error" ? "errors" : "warnings"}`}>
      {issues.map((issue, index) => {
        const action = resolveChecklistAction(issue);
        return (
          <li key={`${issue.code}-${issue.field ?? "field"}-${index}`} className={`pe-checklist-item pe-checklist-item--${severity}`}>
            <span className="pe-checklist-icon" aria-hidden="true">{marker}</span>
            <span className="pe-checklist-message">{issue.message}</span>
            {action && (
              <button type="button" className="pe-checklist-fix" onClick={() => onFix(action)}>
                {fixLabel}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
