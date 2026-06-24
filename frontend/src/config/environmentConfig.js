import { validateEnvironmentsResponse } from "../api/responseValidation.js";

export const ENVIRONMENTS = [];

export function applyEnvironments(environments) {
  const normalized = validateEnvironmentsResponse(environments).map((environment) => ({
    ...environment,
    hdrPath: environment.hdrUrl,
  }));
  ENVIRONMENTS.splice(0, ENVIRONMENTS.length, ...normalized);
  return ENVIRONMENTS;
}

export function getEnvironmentById(id) {
  return ENVIRONMENTS.find((environment) => environment.id === id) ?? null;
}
