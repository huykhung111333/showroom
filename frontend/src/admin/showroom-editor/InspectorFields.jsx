import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, CircleAlert, CircleCheck, Info, Lock, Unlock } from "lucide-react";
import { InfoHint } from "../AdminCommon";
import { formatVectorSummary } from "../showroomEditorHelpers";
import { readinessIssueLabel } from "./publishReadiness";

/**
 * X3 (MAINT-001): shared form-field/section primitives used across the
 * editor's inspector panels (Inspector, ShowroomInspector, LightInspector,
 * WaypointInspector, ScenePanel), extracted verbatim out of
 * ShowroomEditorPage.jsx — no behavior change, just moved. Grouped together
 * (rather than one file per component) because they have no independent
 * identity — each panel imports several of these together and none is used
 * standalone. See tasks/plan.md Phase 6 for the full X3 sequencing notes.
 */
export function PanelMeta({ label, value, className = "" }) {
  return (
    <span className={`v2-panel-meta ${className}`.trim()}>
      {label && <span className="v2-panel-meta__label">{label}</span>}
      <strong className="v2-panel-meta__value">{value}</strong>
    </span>
  );
}

export function PanelStatus({ tone = "neutral", children, className = "" }) {
  const Icon = tone === "success" ? CircleCheck : tone === "neutral" ? null : CircleAlert;
  return (
    <span className={`v2-panel-status${tone !== "neutral" ? ` is-${tone}` : ""} ${className}`.trim()}>
      {Icon && <Icon size={11} aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}

export function PanelNotice({ tone = "info", children, className = "" }) {
  const Icon = tone === "info" ? Info : CircleAlert;
  return (
    <div className={`v2-panel-notice is-${tone} ${className}`.trim()} role={tone === "error" ? "alert" : undefined}>
      <Icon size={14} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

export function InspectorSection({ id, title, summary, summaryLabel, summaryKind = "meta", tone, open, onToggle, children }) {
  const contentId = `v2-inspector-${id}`;
  return (
    <section className={`v2-inspector-group${open ? " is-open" : ""}`}>
      <button
        type="button"
        className="v2-inspector-group-header"
        aria-expanded={open}
        aria-controls={open ? contentId : undefined}
        onClick={() => onToggle(id)}
      >
        <span>
          <strong>{title}</strong>
          {summary && (summaryKind === "status"
            ? <PanelStatus tone={tone}>{summaryLabel ? `${summaryLabel}: ${summary}` : summary}</PanelStatus>
            : <PanelMeta label={summaryLabel} value={summary} />)}
        </span>
        <ChevronDown size={15} />
      </button>
      {open && <div className="v2-inspector-group-body" id={contentId}>{children}</div>}
    </section>
  );
}

export function LockedTransformSummary({ placement, onUnlock }) {
  const { t } = useTranslation("showroomEditor");
  return (
    <section className="v2-inspector-group v2-locked-transform">
      <div className="v2-locked-transform-header">
        <span>
          <strong>{t("inspector.placementHeading")}</strong>
          <PanelStatus tone="warning"><Lock size={11} aria-hidden="true" /> {t("scenePanel.lockedBadge")}</PanelStatus>
        </span>
        <button type="button" className="v2-toolbar-btn" onClick={onUnlock}>
          <Unlock size={13} /> {t("scenePanel.unlockPlacement")}
        </button>
      </div>
      <dl>
        <div><dt>{t("inspector.position")}</dt><dd>{formatVectorSummary(placement.position)}</dd></div>
        <div><dt>{t("inspector.rotation")}</dt><dd>{formatVectorSummary(placement.rotation)}</dd></div>
        <div><dt>{t("inspector.scale")}</dt><dd>{formatVectorSummary(placement.scale)}</dd></div>
      </dl>
    </section>
  );
}

export function Field({ label, value, onChange, disabled = false }) {
  const fieldId = useId();
  return (
    <label className="v2-prop-group" htmlFor={fieldId}>
      <span>{label}</span>
      <input id={fieldId} name={fieldId} value={value ?? ""} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

export function NumberField({ label, value, onChange, step = 0.1, min, max, disabled = false, hint }) {
  const fieldId = useId();
  function handleChange(event) {
    if (event.target.value === "") return;
    const next = Number(event.target.value);
    if (Number.isFinite(next)) onChange(next);
  }
  return (
    <label className="v2-prop-group" htmlFor={fieldId}>
      <span>{label}{hint && <InfoHint text={hint} />}</span>
      <input id={fieldId} name={fieldId} type="number" step={step} min={min} max={max} disabled={disabled} value={value ?? 0} onChange={handleChange} />
    </label>
  );
}

export function VectorField({ label, value = [0, 0, 0], onChange, step = 0.1, min, max, disabled = false, hint, validationMessage }) {
  const vector = Array.isArray(value) ? value : [0, 0, 0];
  const fieldId = useId();
  const [invalidAxes, setInvalidAxes] = useState({});
  const errorId = `${fieldId}-error`;
  return (
    <fieldset className="v2-inspector-section">
      <legend>{label}{hint && <InfoHint text={hint} />}</legend>
      {["X", "Y", "Z"].map((axis, index) => (
        <label key={axis} className="v2-prop-group" htmlFor={`${fieldId}-${axis.toLowerCase()}`}>
          <span>{axis}</span>
          <VectorAxisInput
            key={`${axis}-${Number(vector[index] ?? 0)}`}
            id={`${fieldId}-${axis.toLowerCase()}`}
            name={`${fieldId}-${axis.toLowerCase()}`}
            disabled={disabled}
            step={step}
            min={min}
            max={max}
            value={Number(vector[index] ?? 0)}
            describedBy={validationMessage ? errorId : undefined}
            onValidityChange={(invalid) => setInvalidAxes((current) => ({ ...current, [index]: invalid }))}
            onCommit={(numericValue) => {
              const next = [...vector];
              next[index] = numericValue;
              onChange(next);
            }}
          />
        </label>
      ))}
      {validationMessage && Object.values(invalidAxes).some(Boolean) && (
        <p id={errorId} className="v2-field-error" role="alert">{validationMessage}</p>
      )}
    </fieldset>
  );
}

function VectorAxisInput({ describedBy, disabled, id, max, min, name, onCommit, onValidityChange, step, value }) {
  const [draftValue, setDraftValue] = useState(String(value));
  const [invalid, setInvalid] = useState(false);

  const reportValidity = (nextInvalid) => {
    setInvalid(nextInvalid);
    onValidityChange(nextInvalid);
  };

  return (
    <input
      id={id}
      name={name}
      type="number"
      disabled={disabled}
      step={step}
      min={min}
      max={max}
      value={draftValue}
      aria-invalid={invalid}
      aria-describedby={invalid ? describedBy : undefined}
      onChange={(event) => {
        const rawValue = event.target.value;
        const numericValue = Number(rawValue);
        const valid = rawValue.trim() !== ""
          && Number.isFinite(numericValue)
          && (min == null || numericValue >= min)
          && (max == null || numericValue <= max);
        setDraftValue(rawValue);
        reportValidity(!valid);
        if (valid) onCommit(numericValue);
      }}
      onBlur={() => {
        if (!invalid) return;
        setDraftValue(String(value));
        reportValidity(false);
      }}
    />
  );
}

export function PublishReadinessSummary({ checklist, loading = false, onIssueSelect }) {
  const { t } = useTranslation("showroomEditor");
  if (loading && !checklist) return <p className="admin-muted v2-publish-summary-note">{t("publishReadiness.checkingReadiness")}</p>;
  if (!checklist) return <p className="admin-muted v2-publish-summary-note">{t("publishReadiness.notCheckedYet")}</p>;

  if (checklist.stale) {
    return (
      <div className="v2-publish-summary v2-publish-summary--stale" role="status">
        <span>{t("publishReadiness.needsValidation")}</span>
        <p>{t("publishReadiness.needsValidationDescription")}</p>
      </div>
    );
  }

  const errors = checklist.errors ?? [];
  const warnings = checklist.warnings ?? [];
  const issues = [...errors.map((item) => ({ ...item, severity: "error" })), ...warnings.map((item) => ({ ...item, severity: "warning" }))];

  if (checklist.valid) {
    return (
      <div className="v2-publish-summary v2-publish-summary--ready">
        <span>{t("shell.ready")}</span>
        <p>{t("publishReadiness.allChecksPassed")}</p>
      </div>
    );
  }

  return (
    <div className="v2-publish-summary">
      <div className="v2-publish-summary-row">
        <span>{t("publishReadiness.blockingCount", { count: errors.length })}</span>
        {warnings.length > 0 && <small>{t("publishReadiness.warningCount", { count: warnings.length })}</small>}
      </div>
      <ul className="v2-publish-issue-list">
        {issues.map((item) => (
          <li key={`${item.severity}-${item.code}-${item.field}-${item.message}`} className={`is-${item.severity}`}>
            <button type="button" onClick={() => onIssueSelect?.(item)} title={item.message}>
              {readinessIssueLabel(t, item)}
              {onIssueSelect && <small>{t("publishReadiness.showFixLocation")}</small>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
