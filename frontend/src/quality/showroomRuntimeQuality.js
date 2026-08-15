const RENDERER_TIERS = ["high", "balanced", "constrained"];
export const RENDERER_FRAME_BUDGET_MS = 33;
export const RENDERER_PRESSURE_WINDOWS = 3;
export const RENDERER_DOWNGRADE_COOLDOWN_MS = 30_000;

function normalizeTier(tier) {
  return RENDERER_TIERS.includes(tier) ? tier : "balanced";
}

export function createRendererQualityGovernor(tier) {
  return { tier: normalizeTier(tier), overBudgetWindows: 0, reason: null, cooldownUntil: 0 };
}

export function updateRendererQualityGovernor(state, sample, {
  frameBudgetMs = RENDERER_FRAME_BUDGET_MS,
  pressureWindows = RENDERER_PRESSURE_WINDOWS,
  cooldownMs = RENDERER_DOWNGRADE_COOLDOWN_MS,
  now = Date.now(),
} = {}) {
  const current = state ?? createRendererQualityGovernor("balanced");
  if (now < (current.cooldownUntil ?? 0)) {
    return { ...current, overBudgetWindows: 0 };
  }
  if (!sample?.active || !Number.isFinite(sample.p95FrameTimeMs) || sample.p95FrameTimeMs <= frameBudgetMs) {
    return { ...current, overBudgetWindows: 0 };
  }
  const overBudgetWindows = current.overBudgetWindows + 1;
  if (overBudgetWindows < pressureWindows || current.tier === "constrained") {
    return { ...current, overBudgetWindows };
  }
  const nextTier = RENDERER_TIERS[Math.min(RENDERER_TIERS.indexOf(current.tier) + 1, RENDERER_TIERS.length - 1)];
  return {
    tier: nextTier,
    overBudgetWindows: 0,
    reason: "sustained_frame_pressure",
    cooldownUntil: now + cooldownMs,
  };
}
