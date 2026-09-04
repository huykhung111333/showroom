// Readiness issues come from the API with stable `code` and `field` values.
// Keep the routing rules independent from the inspector so that every surface
// (top bar, summary, future review screen) takes the operator to the same
// correction context.
function indexedField(field, prefix) {
  const escapedPrefix = prefix.replaceAll(".", "\\.");
  const match = new RegExp(`^${escapedPrefix}(?:\\[(\\d+)\\]|\\.(\\d+))`).exec(field ?? "");
  return match ? Number(match[1] ?? match[2]) : null;
}

export function resolveReadinessIssueTarget(issue, config) {
  const field = issue?.field ?? "";
  const placementIndex = indexedField(field, "placements");
  if (placementIndex != null) {
    return { type: "placement", id: config?.placements?.[placementIndex]?.id ?? null };
  }

  const waypointIndex = indexedField(field, "roomConfig.navigation.waypoints");
  if (waypointIndex != null) {
    return {
      type: "waypoint",
      id: config?.roomConfig?.navigation?.waypoints?.[waypointIndex]?.id ?? null,
    };
  }

  const ceilingLightIndex = indexedField(field, "lightingConfig.ceilingLights");
  if (ceilingLightIndex != null) {
    return {
      type: "ceiling_light",
      id: config?.lightingConfig?.ceilingLights?.[ceilingLightIndex]?.id ?? null,
    };
  }

  const localLightIndex = indexedField(field, "lightingConfig.localLights");
  if (localLightIndex != null) {
    return {
      type: "local_light",
      id: config?.lightingConfig?.localLights?.[localLightIndex]?.id ?? null,
    };
  }

  if (field === "thumbnailAssetId" || field.startsWith("gallery[")) return { type: "media" };
  if (field.startsWith("roomConfig.navigation")) return { type: "waypoints" };
  if (field.startsWith("lightingConfig")) return { type: "lighting" };
  return { type: "showroom" };
}

export function readinessIssueLabel(t, issue) {
  // Message remains a safe API fallback for a newly introduced code while the
  // stable code key is what established editor locales render.
  return t(`publishReadiness.issues.${issue?.code}`, { defaultValue: issue?.message ?? issue?.code });
}
