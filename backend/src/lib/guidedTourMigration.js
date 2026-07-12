import { auditGuidedTourConfig } from "./guidedTourMigrationAudit.js";
import { validateProductDraftForPublish } from "./productDraftService.js";

const SUPPORTED_TRANSITIONS = new Set(["smooth_orbit", "dolly_in", "fly_in", "cut"]);
const STEP_ACTIONS = new Set(["discard", "map_hotspot", "keep_legacy"]);
const REFERENCE_ACTIONS = new Set(["clear_action", "always_visible", "keep_legacy"]);

export function previewGuidedTourMigration(config) {
  const source = object(config);
  if (source.hotspotNavigation?.enabled === true) {
    return { status: "already-migrated", classification: "E", patch: {}, blockers: [], diagnostics: [], mapping: [] };
  }

  const audit = auditGuidedTourConfig(source);
  if (audit.classification !== "A" || audit.hotspotTourStepReferences.length > 0) {
    return {
      status: "blocked",
      classification: audit.classification,
      patch: {},
      blockers: [
        ...audit.blockers,
        ...audit.hotspotTourStepReferences.map((reference) => ({ code: "HOTSPOT_TOUR_STEP_REFERENCE", ...reference })),
      ],
      diagnostics: [],
      mapping: [],
    };
  }

  const hotspots = Array.isArray(source.hotspots) ? source.hotspots : [];
  const steps = orderedSteps(source);
  const hotspotById = new Map(hotspots.flatMap((hotspot) => identifiers(hotspot).map((id) => [id, hotspot])));
  const convertedIds = new Set();
  const diagnostics = [];
  const converted = steps.map((step, displayOrder) => {
    const hotspot = hotspotById.get(step.hotspotId);
    convertedIds.add(hotspot);
    const requestedPreset = step.transitionPreset ?? "smooth_orbit";
    const transitionPreset = SUPPORTED_TRANSITIONS.has(requestedPreset) ? requestedPreset : "smooth_orbit";
    if (requestedPreset !== transitionPreset) {
      diagnostics.push({
        code: "UNSUPPORTED_TRANSITION_PRESET",
        stepId: primaryId(step, displayOrder, "step"),
        preset: requestedPreset,
        fallback: transitionPreset,
      });
    }
    return {
      ...clone(hotspot),
      displayOrder,
      title: nonEmpty(step.title) ?? hotspot.title,
      description: nonEmpty(step.description) ?? hotspot.description,
      focus: {
        enabled: true,
        cameraPosition: [...step.cameraPosition],
        target: [...(step.cameraTarget ?? step.target)],
        transitionPreset,
        easingId: step.easingId ?? "smooth",
        durationMs: finiteNonNegative(step.durationMs ?? step.duration, 1200),
      },
    };
  });
  const remaining = hotspots
    .filter((hotspot) => !convertedIds.has(hotspot))
    .map((hotspot, index) => ({ ...clone(hotspot), displayOrder: converted.length + index }));

  return {
    status: "ready",
    classification: "A",
    patch: {
      hotspots: [...converted, ...remaining],
      hotspotNavigation: { enabled: true, showNumbers: true },
    },
    blockers: [],
    diagnostics,
    mapping: steps.map((step, displayOrder) => ({
      stepId: primaryId(step, displayOrder, "step"),
      hotspotId: step.hotspotId,
      displayOrder,
    })),
  };
}

export function applyGuidedTourResolutions(config, resolutions) {
  const next = clone(object(config));
  const steps = Array.isArray(next.tour?.steps) ? next.tour.steps : [];
  const hotspotIds = new Set((next.hotspots ?? []).flatMap((hotspot) => identifiers(hotspot)));
  const audit = auditGuidedTourConfig(next);
  const requiredStepIds = requiredResolutionStepIds(steps, audit.blockers);
  const stepResolutions = object(resolutions?.steps);

  for (const stepId of requiredStepIds) {
    if (!stepResolutions[stepId]) throw new Error(`Missing resolution for tour step "${stepId}"`);
  }

  next.tour = {
    ...object(next.tour),
    steps: steps.flatMap((step, index) => {
      const stepId = primaryId(step, index, "step");
      const resolution = stepResolutions[stepId];
      if (!resolution) return [step];
      if (!STEP_ACTIONS.has(resolution.action)) throw new Error(`Unsupported resolution for tour step "${stepId}"`);
      if (resolution.action === "keep_legacy") throw new Error(`Tour step "${stepId}" remains legacy and cannot be migrated`);
      if (resolution.action === "discard") return [];
      if (!hotspotIds.has(resolution.hotspotId)) {
        throw new Error(`Tour step "${stepId}" maps to unknown hotspot "${resolution.hotspotId ?? ""}"`);
      }
      return [{ ...step, hotspotId: resolution.hotspotId }];
    }),
  };

  const referenceResolutions = object(resolutions?.hotspotReferences);
  for (const reference of audit.hotspotTourStepReferences) {
    const key = `${reference.hotspotId}:${reference.kind}`;
    const resolution = referenceResolutions[key];
    if (!resolution) throw new Error(`Missing hotspot reference resolution for "${key}"`);
    if (!REFERENCE_ACTIONS.has(resolution.action)) throw new Error(`Unsupported hotspot reference resolution for "${key}"`);
    if (resolution.action === "keep_legacy") throw new Error(`Hotspot reference "${key}" remains legacy and cannot be migrated`);
  }

  next.hotspots = (next.hotspots ?? []).map((hotspot, index) => {
    const hotspotId = primaryId(hotspot, index, "hotspot");
    const actionResolution = referenceResolutions[`${hotspotId}:action`];
    const visibilityResolution = referenceResolutions[`${hotspotId}:visibility`];
    return {
      ...hotspot,
      ...(actionResolution?.action === "clear_action"
        ? { action: { ...object(hotspot.action), type: "show_panel", tourStepId: null } }
        : {}),
      ...(visibilityResolution?.action === "always_visible"
        ? { visibilityRule: { ...object(hotspot.visibilityRule), mode: "always", tourStepId: null } }
        : {}),
    };
  });
  return next;
}

export async function previewProductGuidedTourMigration(productId, options = {}, client) {
  const draft = await client.productDraft.findUnique({ where: { productId } });
  if (!draft) throw new Error(`Product draft "${productId}" was not found`);
  const resolved = hasResolutions(options.resolutions)
    ? applyGuidedTourResolutions(draft.configSnapshot, options.resolutions)
    : draft.configSnapshot;
  return { productId, ...previewGuidedTourMigration(resolved) };
}

export async function applyProductGuidedTourMigration(productId, options = {}, client) {
  if (options.confirmProductId !== productId) {
    throw new Error(`Exact --confirm-product confirmation is required for "${productId}"`);
  }
  const validateDraft = options.validateDraft ?? validateProductDraftForPublish;
  return client.$transaction(async (tx) => {
    const draft = await tx.productDraft.findUnique({ where: { productId } });
    if (!draft) throw new Error(`Product draft "${productId}" was not found`);
    const resolved = hasResolutions(options.resolutions)
      ? applyGuidedTourResolutions(draft.configSnapshot, options.resolutions)
      : draft.configSnapshot;
    const preview = previewGuidedTourMigration(resolved);
    if (preview.status === "blocked") {
      const codes = preview.blockers.map((blocker) => blocker.code).join(", ");
      throw new Error(`Migration is blocked: ${codes}`);
    }
    if (preview.status === "already-migrated") {
      return { productId, status: "already-migrated", diagnostics: preview.diagnostics };
    }
    const configSnapshot = { ...resolved, ...preview.patch };
    await tx.productDraft.update({ where: { productId }, data: { configSnapshot } });
    const validation = await validateDraft(productId, tx);
    if (!validation.valid) {
      const codes = (validation.errors ?? []).map((error) => error.code).filter(Boolean).join(", ") || "UNKNOWN";
      throw new Error(`Migration validation failed: ${codes}`);
    }
    return {
      productId,
      status: "applied",
      diagnostics: preview.diagnostics,
      warnings: (validation.warnings ?? []).map((warning) => warning.code).filter(Boolean),
    };
  });
}

function requiredResolutionStepIds(steps, blockers) {
  const indexes = new Set();
  for (const blocker of blockers) {
    if (Number.isInteger(blocker.stepIndex)) indexes.add(blocker.stepIndex);
    if (blocker.code === "DUPLICATE_HOTSPOT_TARGET") {
      for (const index of blocker.stepIndexes.slice(1)) indexes.add(index);
    }
  }
  return new Set([...indexes].map((index) => primaryId(steps[index], index, "step")));
}

function orderedSteps(config) {
  const steps = Array.isArray(config.tour?.steps) ? config.tour.steps : [];
  return steps.map((step, index) => ({ step, index })).sort((a, b) => {
    const ao = Number.isFinite(Number(a.step?.order)) ? Number(a.step.order) : a.index;
    const bo = Number.isFinite(Number(b.step?.order)) ? Number(b.step.order) : b.index;
    return ao - bo || a.index - b.index;
  }).map(({ step }) => step);
}

function identifiers(value) {
  return [value?.localId, value?.id].filter((item) => typeof item === "string" && item);
}

function primaryId(value, index, prefix) {
  return identifiers(value)[0] ?? `${prefix}-index-${index}`;
}

function object(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function nonEmpty(value) {
  return typeof value === "string" && value.trim() ? value : null;
}

function finiteNonNegative(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function clone(value) {
  return structuredClone(value);
}

function hasResolutions(value) {
  return value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0;
}
