export const CLEANUP_MIGRATION_CHECKSUMS = Object.freeze({
  preflight: "a27bc95b33d8e4cc5e8e0b462f1820a83697fd7edde5cd835868f2d5b22f8022",
  historicalCoordination: "bdc966648cf63f25c21298e13d00af948cbc8f36c62bfef8bdedfffebfd042fc",
  interimCoordination: "60bce577d38d3db60a76e07a28354c6fe20ff78e7b7d203938c271e31cb4111a",
  binding: "bbedee1bda3eb0857b123e65fcd10a9d58e6773bad21d86620d39a6d522edd58",
  runtimeIdentity: "fbe3d3b82764270770f7786017108614431a87b56285b43396c6e8988d29c9c6",
});

export const HISTORICAL_COORDINATION_CHECKSUM = CLEANUP_MIGRATION_CHECKSUMS.historicalCoordination;
export const INTERIM_COORDINATION_CHECKSUM = CLEANUP_MIGRATION_CHECKSUMS.interimCoordination;

const INTERIM_COLUMNS = Object.freeze({
  candidateSetDigest: "text:not-null:no-default",
  cleanupUnitIdentity: "text:not-null:no-default",
  barrierBackendRevision: "text:nullable:no-default",
  barrierAttestedAt: "timestamp without time zone:nullable:no-default",
});
const BOUND_COLUMNS = Object.freeze({
  ...INTERIM_COLUMNS,
  backendRevision: "text:not-null:no-default",
  backendDeploymentEpoch: "text:not-null:no-default",
  databaseFingerprint: "text:not-null:no-default",
  approvalValidUntil: "timestamp without time zone:not-null:no-default",
  barrierEnvironment: "text:nullable:no-default",
  barrierDatabaseFingerprint: "text:nullable:no-default",
  barrierBackendDeploymentEpoch: "text:nullable:no-default",
});

export function evaluateAssetCleanupMigrationState({
  checksums = {},
  operationCount = 0,
  columns = {},
  temporaryFencePresent = false,
  runtimeIdentityContract = false,
} = {}) {
  const checksumError = validateKnownChecksums(checksums);
  if (checksumError) return blocked(checksumError);

  const { preflight = null, coordination = null, binding = null, runtimeIdentity = null } = checksums;
  if (!binding && operationCount !== 0) return blocked("PREEXISTING_CLEANUP_OPERATIONS");
  if (!coordination) {
    if (!columnsMatch(columns, {})) return blocked("PRE_COORDINATION_SCHEMA_DRIFT");
    if (binding || runtimeIdentity || runtimeIdentityContract) return blocked("MIGRATION_ORDER_DRIFT");
    if (preflight) {
      return temporaryFencePresent
        ? { ok: true, state: "FENCED_PRE_COORDINATION" }
        : blocked("PREFLIGHT_FENCE_MISSING");
    }
    return temporaryFencePresent
      ? blocked("UNREGISTERED_PREFLIGHT_FENCE")
      : { ok: true, state: "PRE_COORDINATION" };
  }

  const coordinationColumns = coordination === CLEANUP_MIGRATION_CHECKSUMS.interimCoordination
    ? INTERIM_COLUMNS
    : {};
  if (!binding) {
    if (runtimeIdentity || runtimeIdentityContract) return blocked("MIGRATION_ORDER_DRIFT");
    if (!columnsMatch(columns, coordinationColumns)) return blocked("COORDINATION_SCHEMA_DRIFT");
    if (preflight && !temporaryFencePresent) return blocked("PREFLIGHT_FENCE_MISSING");
    if (!preflight && temporaryFencePresent) return blocked("UNREGISTERED_PREFLIGHT_FENCE");
    return {
      ok: true,
      state: `${preflight ? "FENCED_" : ""}${coordination === CLEANUP_MIGRATION_CHECKSUMS.interimCoordination ? "INTERIM" : "HISTORICAL"}_COORDINATION`,
    };
  }

  if (!preflight) return blocked("BINDING_WITHOUT_PREFLIGHT");
  if (temporaryFencePresent) return blocked("STALE_PREFLIGHT_FENCE");
  if (!columnsMatch(columns, BOUND_COLUMNS)) return blocked("BOUND_COORDINATION_SCHEMA_DRIFT");
  if (!runtimeIdentity) {
    return runtimeIdentityContract
      ? blocked("UNREGISTERED_RUNTIME_IDENTITY_SCHEMA")
      : { ok: true, state: "BOUND_COORDINATION" };
  }
  return runtimeIdentityContract
    ? { ok: true, state: "CURRENT" }
    : blocked("RUNTIME_IDENTITY_SCHEMA_DRIFT");
}

function validateKnownChecksums(checksums) {
  const allowed = {
    preflight: [CLEANUP_MIGRATION_CHECKSUMS.preflight],
    coordination: [
      CLEANUP_MIGRATION_CHECKSUMS.historicalCoordination,
      CLEANUP_MIGRATION_CHECKSUMS.interimCoordination,
    ],
    binding: [CLEANUP_MIGRATION_CHECKSUMS.binding],
    runtimeIdentity: [CLEANUP_MIGRATION_CHECKSUMS.runtimeIdentity],
  };
  for (const [name, checksum] of Object.entries(checksums)) {
    if (checksum && !allowed[name]?.includes(checksum)) return `UNKNOWN_${name.toUpperCase()}_CHECKSUM`;
  }
  return null;
}

function columnsMatch(actual, expected) {
  const keys = new Set([...Object.keys(actual), ...Object.keys(expected)]);
  return [...keys].every((key) => (actual[key] ?? null) === (expected[key] ?? null));
}

function blocked(code) {
  return { ok: false, code };
}
