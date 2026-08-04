import "dotenv/config";
import { localStorageProvider } from "./storageProviders/localStorageProvider.js";
import { createPublicR2StorageProvider } from "./storageProviders/publicR2StorageProvider.js";
import { createR2StorageProvider } from "./storageProviders/r2StorageProvider.js";
import { parseStorageConfig } from "./storageConfig.js";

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
    verifiedQuarantine: selectedStorageProvider.capabilities?.verifiedQuarantine === true,
  },
};
