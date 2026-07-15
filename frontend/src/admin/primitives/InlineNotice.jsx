import { AlertTriangle, CheckCircle2, CircleAlert, Info } from "lucide-react";

const VARIANT_ICON = { info: Info, warning: AlertTriangle, error: CircleAlert, success: CheckCircle2 };

// In-page banner for persistent state (validation summary, stale-data notice,
// permission notice) — distinct from <Toast>, which is a transient, global,
// auto-dismissing notification for the result of an action just taken.
export function InlineNotice({ variant = "info", title, children, action }) {
  const Icon = VARIANT_ICON[variant] ?? Info;
  return (
    <div className={`admin-inline-notice admin-inline-notice--${variant}`} role={variant === "error" ? "alert" : "status"}>
      <Icon size={16} aria-hidden="true" />
      <div className="admin-inline-notice__body">
        {title && <strong>{title}</strong>}
        {children}
      </div>
      {action && <div className="admin-inline-notice__action">{action}</div>}
    </div>
  );
}
