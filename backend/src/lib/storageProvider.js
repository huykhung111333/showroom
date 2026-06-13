import "dotenv/config";
import { localStorageProvider } from "./storageProviders/localStorageProvider.js";
import { createR2StorageProvider } from "./storageProviders/r2StorageProvider.js";
import { parseStorageConfig } from "./storageConfig.js";

export const storageConfig = parseStorageConfig();

export const storageProvider =
  storageConfig.provider === "r2"
    ? createR2StorageProvider({ config: storageConfig.r2 })
    : localStorageProvider;
