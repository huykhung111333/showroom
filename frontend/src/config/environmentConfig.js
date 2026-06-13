export const FALLBACK_ENVIRONMENTS = [];

export let DEFAULT_ENVIRONMENT_ID = null;
export const ENVIRONMENTS = [];

export function applyEnvironments(environments) {
  ENVIRONMENTS.splice(
    0,
    ENVIRONMENTS.length,
    ...(Array.isArray(environments) ? environments : []).map((environment) => ({
      ...environment,
      type: "local-hdr",
      hdrPath: environment.hdrUrl ?? null,
    })),
  );
  DEFAULT_ENVIRONMENT_ID =
    environments?.find((environment) => environment.isDefault)?.id ??
    environments?.[0]?.id ??
    null;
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
