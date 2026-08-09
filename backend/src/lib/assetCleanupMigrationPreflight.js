export const HISTORICAL_COORDINATION_CHECKSUM = "bdc966648cf63f25c21298e13d00af948cbc8f36c62bfef8bdedfffebfd042fc";
export const INTERIM_COORDINATION_CHECKSUM = "60bce577d38d3db60a76e07a28354c6fe20ff78e7b7d203938c271e31cb4111a";

export function evaluateAssetCleanupMigrationState({
  coordinationChecksum = null,
  bindingApplied = false,
  operationCount = 0,
  columns = {},
} = {}) {
  if (operationCount !== 0) return blocked("PREEXISTING_CLEANUP_OPERATIONS");
  if (!coordinationChecksum) {
    return anyBindingColumn(columns)
      ? blocked("COORDINATION_SCHEMA_WITHOUT_MIGRATION")
      : { ok: true, state: "PRE_COORDINATION" };
  }
  if (![HISTORICAL_COORDINATION_CHECKSUM, INTERIM_COORDINATION_CHECKSUM].includes(coordinationChecksum)) {
    return blocked("UNKNOWN_COORDINATION_CHECKSUM");
  }
  if (bindingApplied) {
    return currentColumnsPresent(columns)
      ? { ok: true, state: "CURRENT" }
      : blocked("CURRENT_BINDING_SCHEMA_INCOMPLETE");
  }
  if (coordinationChecksum === HISTORICAL_COORDINATION_CHECKSUM) {
    return anyBindingColumn(columns)
      ? blocked("HISTORICAL_COORDINATION_SCHEMA_DRIFT")
      : { ok: true, state: "HISTORICAL_COORDINATION" };
  }
  return interimColumnsExact(columns)
    ? { ok: true, state: "INTERIM_COORDINATION" }
    : blocked("INTERIM_COORDINATION_SCHEMA_DRIFT");
}

function currentColumnsPresent(columns) {
  return [
    "candidateSetDigest",
    "cleanupUnitIdentity",
    "barrierBackendRevision",
    "barrierAttestedAt",
    "backendRevision",
    "backendDeploymentEpoch",
    "databaseFingerprint",
    "approvalValidUntil",
  ].every((key) => columns[key] === true);
}

function interimColumnsExact(columns) {
  return columns.candidateSetDigest === true
    && columns.cleanupUnitIdentity === true
    && columns.barrierBackendRevision === true
    && columns.barrierAttestedAt === true
    && columns.backendRevision !== true
    && columns.backendDeploymentEpoch !== true
    && columns.databaseFingerprint !== true
    && columns.approvalValidUntil !== true;
}

function anyBindingColumn(columns) {
  return Object.values(columns).some((value) => value === true);
}

function blocked(code) {
  return { ok: false, code };
}
