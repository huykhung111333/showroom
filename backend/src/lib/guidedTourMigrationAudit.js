const CLASSIFICATIONS = ["A", "B", "C", "D", "E", "M"];

export function auditGuidedTourConfig(config) {
  const hotspots = Array.isArray(config?.hotspots) ? config.hotspots : [];
  const steps = Array.isArray(config?.tour?.steps)
    ? config.tour.steps
    : Array.isArray(config?.tourSteps)
      ? config.tourSteps
      : [];
  const hotspotIds = new Set(hotspots.flatMap((item) => identifiers(item)));
  const tourStepIds = new Set(steps.flatMap((item) => identifiers(item)));
  const blockers = [];
  const stepIndexesByHotspotId = new Map();

  steps.forEach((item, stepIndex) => {
    const stepId = primaryIdentifier(item, stepIndex, "step");
    const invalidCameraFields = [];
    if (!isVec3(item?.cameraPosition)) invalidCameraFields.push("cameraPosition");
    if (!isVec3(item?.cameraTarget ?? item?.target)) invalidCameraFields.push("cameraTarget");
    if (invalidCameraFields.length > 0) {
      blockers.push({ code: "INVALID_CAMERA", fields: invalidCameraFields, stepIndex, stepId });
    }

    if (!item?.hotspotId) {
      blockers.push({ code: "STEP_WITHOUT_HOTSPOT", stepIndex, stepId });
      return;
    }
    if (!hotspotIds.has(item.hotspotId)) {
      blockers.push({ code: "BROKEN_HOTSPOT_REFERENCE", hotspotId: item.hotspotId, stepIndex, stepId });
      return;
    }
    const indexes = stepIndexesByHotspotId.get(item.hotspotId) ?? [];
    indexes.push(stepIndex);
    stepIndexesByHotspotId.set(item.hotspotId, indexes);
  });

  for (const [hotspotId, stepIndexes] of stepIndexesByHotspotId) {
    if (stepIndexes.length > 1) {
      blockers.push({ code: "DUPLICATE_HOTSPOT_TARGET", hotspotId, stepIndexes });
    }
  }

  const hotspotTourStepReferences = [];
  hotspots.forEach((item, hotspotIndex) => {
    const hotspotId = primaryIdentifier(item, hotspotIndex, "hotspot");
    addTourStepReference(hotspotTourStepReferences, hotspotId, "action", item?.action?.tourStepId, tourStepIds);
    addTourStepReference(
      hotspotTourStepReferences,
      hotspotId,
      "visibility",
      item?.visibilityRule?.tourStepId,
      tourStepIds,
    );
  });

  return {
    // Runtime (resolveHotspotNavigationRuntime) treats hotspotNavigation.enabled
    // as authoritative and never reads tour.steps through the legacy adapter once
    // set, matching previewGuidedTourMigration's own already-migrated short-circuit.
    // Any remaining step blockers below are therefore dead data, not action items.
    classification: config?.hotspotNavigation?.enabled === true ? "M" : classify(steps.length, blockers),
    stepCount: steps.length,
    hotspotCount: hotspots.length,
    blockers,
    hotspotTourStepReferences,
  };
}

export function summarizeGuidedTourAudit(results) {
  const classifications = Object.fromEntries(CLASSIFICATIONS.map((key) => [key, 0]));
  let hotspotTourStepReferences = 0;
  let danglingHotspotTourStepReferences = 0;

  for (const result of results) {
    if (Object.hasOwn(classifications, result.classification)) classifications[result.classification] += 1;
    const references = Array.isArray(result.hotspotTourStepReferences) ? result.hotspotTourStepReferences : [];
    hotspotTourStepReferences += references.length;
    danglingHotspotTourStepReferences += references.filter((item) => item.dangling).length;
  }

  return {
    snapshots: results.length,
    classifications,
    hotspotTourStepReferences,
    danglingHotspotTourStepReferences,
  };
}

function classify(stepCount, blockers) {
  if (stepCount === 0) return "E";
  if (blockers.some((item) => item.code === "BROKEN_HOTSPOT_REFERENCE" || item.code === "INVALID_CAMERA")) return "D";
  if (blockers.some((item) => item.code === "DUPLICATE_HOTSPOT_TARGET")) return "B";
  if (blockers.some((item) => item.code === "STEP_WITHOUT_HOTSPOT")) return "C";
  return "A";
}

function addTourStepReference(output, hotspotId, kind, tourStepId, tourStepIds) {
  if (typeof tourStepId !== "string" || !tourStepId) return;
  output.push({ hotspotId, kind, tourStepId, dangling: !tourStepIds.has(tourStepId) });
}

function identifiers(value) {
  return [value?.localId, value?.id].filter((item) => typeof item === "string" && item);
}

function primaryIdentifier(value, index, prefix) {
  return identifiers(value)[0] ?? `${prefix}-index-${index}`;
}

function isVec3(value) {
  return Array.isArray(value) && value.length === 3 && value.every((item) => Number.isFinite(Number(item)));
}
