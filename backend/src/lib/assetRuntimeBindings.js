import { createHash } from "node:crypto";

export function resolveAssetRuntimeBindings(env = process.env, {
  databaseInstallationId = null,
  databaseOid = null,
} = {}) {
  const databaseUrl = safeUrlIdentity(env.DATABASE_URL);
  const databaseGeneration = env.ASSET_DATABASE_GENERATION?.trim() || null;
  const storageIdentity = [env.STORAGE_PROVIDER, env.R2_ACCOUNT_ID, env.R2_BUCKET_NAME]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join("|");
  return {
    environment: env.SHOWROOM_ENVIRONMENT?.trim() || null,
    databaseFingerprint: databaseUrl && databaseInstallationId && databaseOid && databaseGeneration
      ? digestIdentity(`${databaseUrl}|installation=${databaseInstallationId}|oid=${databaseOid}|generation=${databaseGeneration}`)
      : null,
    storageFingerprint: digestIdentity(storageIdentity),
    publicEndpointFingerprint: digestIdentity(safeUrlIdentity(env.R2_PUBLIC_BASE_URL)),
    backendRevision: env.RENDER_GIT_COMMIT?.trim() || env.GIT_COMMIT_SHA?.trim() || null,
    backendDeploymentEpoch: digestIdentity(
      env.RENDER_INSTANCE_ID?.trim() || env.ASSET_PRESIGN_DEPLOYMENT_EPOCH?.trim(),
    ),
    workerRevision: env.ASSET_WORKER_REVISION?.trim() || null,
  };
}

export async function resolveAssetRuntimeBindingsFromDatabase(client, env = process.env) {
  const [identity, databaseRows] = await Promise.all([
    client.assetRuntimeIdentity.findUnique({
      where: { id: "primary" },
      select: { installationId: true },
    }),
    client.$queryRaw`SELECT oid::text AS "databaseOid" FROM pg_database WHERE datname = current_database()`,
  ]);
  const databaseOid = databaseRows[0]?.databaseOid;
  if (!identity || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity.installationId)) {
    throw new Error("Asset runtime database identity is unavailable");
  }
  if (!/^\d+$/.test(databaseOid ?? "")) throw new Error("Asset runtime database identity is unavailable");
  return resolveAssetRuntimeBindings(env, { databaseInstallationId: identity.installationId, databaseOid });
}

function safeUrlIdentity(value) {
  try {
    const url = new URL(value);
    const schema = url.searchParams.get("schema") ?? "public";
    const sslmode = url.searchParams.get("sslmode") ?? "default";
    return `${url.protocol}//${url.hostname}:${url.port || "default"}${url.pathname}|schema=${schema}|sslmode=${sslmode}`;
  } catch {
    return "";
  }
}

function digestIdentity(value) {
  return value ? `sha256:${createHash("sha256").update(value).digest("hex")}` : null;
}
