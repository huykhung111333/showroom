export let DEFAULT_ENVIRONMENT_ID = null;
export const ENVIRONMENTS = [];

const DEFAULT_ENVIRONMENT_LOOK = {
  environmentIntensity: 1,
  backgroundMode: "color",
  backgroundColor: "#f2f0eb",
  backgroundBlurriness: 0.35,
};

export function applyEnvironments(environments) {
  const sorted = (Array.isArray(environments) ? [...environments] : []).sort(
    (a, b) => {
      const nameOrder = a.name.localeCompare(b.name, undefined, {
        sensitivity: "base",
      });
      return nameOrder !== 0 ? nameOrder : a.id.localeCompare(b.id);
    },
  );

  ENVIRONMENTS.splice(
    0,
    ENVIRONMENTS.length,
    ...sorted.map((environment) => ({
      ...environment,
      type: "r2-hdr",
      hdrPath: environment.hdrUrl ?? null,
      environmentIntensity:
        environment.environmentIntensity ??
        DEFAULT_ENVIRONMENT_LOOK.environmentIntensity,
      backgroundMode:
        environment.backgroundMode ?? DEFAULT_ENVIRONMENT_LOOK.backgroundMode,
      backgroundColor:
        environment.backgroundColor ?? DEFAULT_ENVIRONMENT_LOOK.backgroundColor,
      backgroundBlurriness:
        environment.backgroundBlurriness ??
        DEFAULT_ENVIRONMENT_LOOK.backgroundBlurriness,
    })),
  );

  DEFAULT_ENVIRONMENT_ID =
    ENVIRONMENTS.find((environment) => environment.isDefault)?.id ??
    ENVIRONMENTS[0]?.id ??
    null;
  return DEFAULT_ENVIRONMENT_ID;
}

export function getEnvironmentById(environmentId) {
  return (
    ENVIRONMENTS.find((environment) => environment.id === environmentId) ??
    ENVIRONMENTS.find(
      (environment) => environment.id === DEFAULT_ENVIRONMENT_ID
    ) ??
    null
  );
}

export function isValidEnvironmentId(environmentId) {
  return ENVIRONMENTS.some((environment) => environment.id === environmentId);
}
