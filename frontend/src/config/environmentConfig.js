export const FALLBACK_ENVIRONMENTS = [];
export const FALLBACK_HDR_PATH = "/hdr/dusk.hdr";

export let DEFAULT_ENVIRONMENT_ID = null;
export const ENVIRONMENTS = [];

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
      type: "local-hdr",
      hdrPath: environment.hdrUrl ?? null,
    })),
  );

  DEFAULT_ENVIRONMENT_ID = ENVIRONMENTS[0]?.id ?? null;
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
