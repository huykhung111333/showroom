export function getOpsOverviewStatus({ errors = [], issues = [] } = {}) {
  if (errors.length > 0) return "partial";
  if (issues.some((issue) => issue.severity === "critical")) return "critical";
  if (issues.length > 0) return "attention";
  return "healthy";
}

export function formatOpsAuditAction(t, action) {
  if (!action) return null;
  const translationKey = action.replaceAll(".", "_").replaceAll("-", "_");
  return t(`opsOverview.auditActions.${translationKey}`, { defaultValue: action });
}
