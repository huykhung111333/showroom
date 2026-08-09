import { createHash } from "node:crypto";

export function resolveAssetRuntimeBindings(env = process.env) {
  const databaseUrl = safeUrlIdentity(env.DATABASE_URL);
  const storageIdentity = [env.STORAGE_PROVIDER, env.R2_ACCOUNT_ID, env.R2_BUCKET_NAME]
    .map((value) => value?.trim())
    .filter(Boolean)
    .join("|");
  return {
    environment: env.SHOWROOM_ENVIRONMENT?.trim() || null,
    databaseFingerprint: digestIdentity(databaseUrl),
    storageFingerprint: digestIdentity(storageIdentity),
    publicEndpointFingerprint: digestIdentity(safeUrlIdentity(env.R2_PUBLIC_BASE_URL)),
    backendRevision: env.RENDER_GIT_COMMIT?.trim() || env.GIT_COMMIT_SHA?.trim() || null,
    backendDeploymentEpoch: digestIdentity(
      env.RENDER_INSTANCE_ID?.trim() || env.ASSET_PRESIGN_DEPLOYMENT_EPOCH?.trim(),
    ),
    workerRevision: env.ASSET_WORKER_REVISION?.trim() || null,
  };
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
