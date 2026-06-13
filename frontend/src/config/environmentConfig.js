export const FALLBACK_ENVIRONMENTS = [
  {
    id: "dawn",
    name: "Dawn",
    type: "local-hdr",
    hdrPath: "/hdr/dawn.hdr",
    ambientIntensity: 0.8,
    directionalIntensity: 1.4,
    directionalPosition: [4, 6, 4],
  },
  {
    id: "dusk",
    name: "Dusk",
    type: "local-hdr",
    hdrPath: "/hdr/dusk.hdr",
    ambientIntensity: 0.45,
    directionalIntensity: 0.9,
    directionalPosition: [-4, 4, 3],
  },
];

export let DEFAULT_ENVIRONMENT_ID = "dawn";
export const ENVIRONMENTS = FALLBACK_ENVIRONMENTS.map((environment) => ({
  ...environment,
}));

export function applyEnvironments(environments) {
  if (!Array.isArray(environments) || environments.length === 0) {
    throw new Error("Environment API returned no environments");
  }

  ENVIRONMENTS.splice(
    0,
    ENVIRONMENTS.length,
    ...environments.map((environment) => ({
      ...environment,
      type: "local-hdr",
      hdrPath: environment.hdrUrl ?? getFallbackEnvironment(environment.id)?.hdrPath,
    })),
  );
  DEFAULT_ENVIRONMENT_ID =
    environments.find((environment) => environment.isDefault)?.id ??
    environments[0].id;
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

function getFallbackEnvironment(environmentId) {
  return FALLBACK_ENVIRONMENTS.find(
    (environment) => environment.id === environmentId,
  );
}
