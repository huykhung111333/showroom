const SUPPORTED_TRANSITIONS = new Set(["smooth_orbit", "dolly_in", "fly_in", "cut"]);

// Navigation eligibility depends on runtime visibility (layer, variant,
// tour-step compatibility, and distance). The pure helper therefore accepts a
// predicate instead of duplicating those rules. Without one, every valid
// hotspot object is eligible.
export function listHotspotNavigationEntries(hotspots, options = {}) {
  const source = Array.isArray(hotspots) ? hotspots : [];
  const isEligible = typeof options.isEligible === "function" ? options.isEligible : () => true;

  return source
    .map((entry, sourceIndex) => ({ entry, sourceIndex }))
    .filter(({ entry }) => entry && typeof entry === "object" && isEligible(entry))
    .sort((left, right) => compareOrder(left, right))
    .map(({ entry }) => entry);
}

export function getHotspotNavigationIndex(entries, activeId) {
  if (!activeId || !Array.isArray(entries)) return -1;
  return entries.findIndex((entry) => entry?.localId === activeId || entry?.id === activeId);
}

export function getHotspotNavigationTargetIndex(currentIndex, delta, length) {
  if (!Number.isInteger(length) || length <= 0) return -1;
  const safeCurrent = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < length
    ? currentIndex
    : delta >= 0 ? -1 : length;
  return Math.max(0, Math.min(length - 1, safeCurrent + delta));
}

export function adaptLegacyTourToHotspotNavigation(config) {
  const hotspots = Array.isArray(config?.hotspots) ? config.hotspots : [];
  const steps = Array.isArray(config?.tour?.steps)
    ? config.tour.steps
    : Array.isArray(config?.tourSteps) ? config.tourSteps : [];
  if (steps.length === 0) return { status: "no-tour", entries: [], diagnostics: [] };

  const hotspotById = new Map();
  for (const entry of hotspots) {
    for (const id of identifiers(entry)) hotspotById.set(id, entry);
  }

  const diagnostics = [];
  const usedHotspotIds = new Set();
  const entries = [];

  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    const stepId = identifiers(step)[0] ?? `step-index-${index}`;
    const hotspotId = step?.hotspotId;
    const target = step?.cameraTarget ?? step?.target;

    if (!hotspotId) {
      diagnostics.push({ code: "STEP_WITHOUT_HOTSPOT", stepId });
      continue;
    }
    const hotspot = hotspotById.get(hotspotId);
    if (!hotspot) {
      diagnostics.push({ code: "BROKEN_HOTSPOT_REFERENCE", hotspotId, stepId });
      continue;
    }
    if (usedHotspotIds.has(hotspotId)) {
      diagnostics.push({ code: "DUPLICATE_HOTSPOT_TARGET", hotspotId, stepId });
      continue;
    }
    if (!isVec3(step?.cameraPosition) || !isVec3(target)) {
      diagnostics.push({ code: "INVALID_CAMERA", stepId });
      continue;
    }
    usedHotspotIds.add(hotspotId);

    const requestedPreset = step.transitionPreset ?? "smooth_orbit";
    const transitionPreset = SUPPORTED_TRANSITIONS.has(requestedPreset) ? requestedPreset : "smooth_orbit";
    if (transitionPreset !== requestedPreset) {
      diagnostics.push({
        code: "UNSUPPORTED_TRANSITION_PRESET",
        fallback: transitionPreset,
        preset: requestedPreset,
        stepId,
      });
    }

    entries.push({
      ...hotspot,
      displayOrder: index,
      title: typeof step.title === "string" && step.title ? step.title : hotspot.title,
      description: typeof step.description === "string" && step.description ? step.description : hotspot.description,
      focus: {
        enabled: true,
        cameraPosition: [...step.cameraPosition],
        target: [...target],
        transitionPreset,
        easingId: step.easingId ?? "smooth",
        durationMs: finiteNonNegative(step.durationMs ?? step.duration, 1200),
      },
    });
  }

  const incompatible = diagnostics.some((item) => item.code !== "UNSUPPORTED_TRANSITION_PRESET");
  return incompatible
    ? { status: "incompatible", entries: [], diagnostics }
    : { status: "compatible", entries, diagnostics };
}

export function resolveHotspotNavigationRuntime(config, options = {}) {
  const explicitlyEnabled = config?.hotspotNavigation?.enabled === true;
  const explicitlyDisabled = config?.hotspotNavigation?.enabled === false;
  if (options.disabled === true || explicitlyDisabled) {
    return { mode: "legacy", entries: [], diagnostics: [], showNumbers: false };
  }
  if (explicitlyEnabled) {
    return {
      mode: "new",
      entries: listHotspotNavigationEntries(config?.hotspots),
      diagnostics: [],
      showNumbers: config.hotspotNavigation?.showNumbers !== false,
    };
  }

  const adapted = adaptLegacyTourToHotspotNavigation(config);
  if (adapted.status === "compatible") {
    return { mode: "legacy-adapter", entries: adapted.entries, diagnostics: adapted.diagnostics, showNumbers: true };
  }
  return { mode: "legacy", entries: [], diagnostics: adapted.diagnostics, showNumbers: false };
}

function compareOrder(left, right) {
  const leftOrder = finiteOrder(left.entry?.displayOrder);
  const rightOrder = finiteOrder(right.entry?.displayOrder);
  if (leftOrder !== rightOrder) return leftOrder - rightOrder;
  return left.sourceIndex - right.sourceIndex;
}

function finiteOrder(value) {
  return Number.isFinite(Number(value)) ? Number(value) : Number.POSITIVE_INFINITY;
}

function finiteNonNegative(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function identifiers(value) {
  return [value?.localId, value?.id].filter((item) => typeof item === "string" && item);
}

function isVec3(value) {
  return Array.isArray(value) && value.length === 3 && value.every((item) => Number.isFinite(Number(item)));
}
