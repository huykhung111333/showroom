import dotenv from "dotenv";
import { localStorageProvider } from "./storageProviders/localStorageProvider.js";
import { createPublicR2StorageProvider } from "./storageProviders/publicR2StorageProvider.js";
import { createR2StorageProvider } from "./storageProviders/r2StorageProvider.js";
import { parseStorageConfig } from "./storageConfig.js";

const dotenvResult = dotenv.config();
assertNoLocalR2CredentialConflict(dotenvResult.parsed);

export const storageConfig = parseStorageConfig();

const selectedStorageProvider =
  storageConfig.provider === "r2"
    ? storageConfig.r2.publicReadOnly
      ? createPublicR2StorageProvider({ config: storageConfig.r2 })
      : createR2StorageProvider({ config: storageConfig.r2 })
    : localStorageProvider;

export const storageProvider = {
  ...selectedStorageProvider,
  capabilities: {
    directUpload: selectedStorageProvider.capabilities?.directUpload === true,
    profileMediaWrite: selectedStorageProvider.capabilities?.profileMediaWrite === true,
    signedRead: selectedStorageProvider.capabilities?.signedRead === true,
    authenticatedRead: selectedStorageProvider.capabilities?.authenticatedRead === true,
    safePreviewArtifactDelete: selectedStorageProvider.capabilities?.safePreviewArtifactDelete === true,
  },
};

// dotenv deliberately keeps already-exported variables. That is appropriate in
// production containers, but a developer shell with an old R2 key otherwise
// silently overrides a newly rotated backend/.env credential and turns every
// private worker GET into an opaque storage failure. Fail before any request in
// local development; production relies only on its injected environment.
export function assertNoLocalR2CredentialConflict(fileEnv) {
  if (["production", "test"].includes(process.env.NODE_ENV) || process.env.STORAGE_PROVIDER !== "r2" || !fileEnv) return;
  const conflicting = ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_SESSION_TOKEN"]
    .filter((key) => fileEnv[key] && process.env[key] && fileEnv[key] !== process.env[key]);
  if (conflicting.length > 0) {
    const error = new Error("R2 credentials in the process environment conflict with backend/.env; remove stale exported credentials and restart the worker");
    error.code = "R2_CREDENTIAL_ENV_CONFLICT";
    throw error;
  }
}
