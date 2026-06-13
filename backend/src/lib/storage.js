import { storageProvider } from "./storageProvider.js";
import { STORAGE_DIRECTORY } from "./storageProviders/localStorageProvider.js";
export { STORAGE_DIRECTORY };

export async function ensureStorageReady() {
  await storageProvider.ensureReady();
}

export function toStorageUrl(req, value) {
  return storageProvider.resolvePublicUrl(value, req);
}

export function buildPublicAssetUrl(req, assetKey) {
  return storageProvider.resolvePublicUrl(assetKey, req);
}

export function normalizeAssetKey(value) {
  return storageProvider.validateKey(value);
}
