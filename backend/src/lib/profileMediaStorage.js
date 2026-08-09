import { StorageOperationError } from "./storageErrors.js";
import { storageProvider } from "./storageProvider.js";

export const PROFILE_MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const PROFILE_MEDIA_READ_TTL_SECONDS = 300;

export function createProfileMediaStorage(provider) {
  const capabilities = Object.freeze({
    profileMediaWrite: provider.capabilities?.profileMediaWrite === true,
    signedRead: provider.capabilities?.signedRead === true,
    authenticatedRead: provider.capabilities?.authenticatedRead === true,
    safeProfileMediaDelete: provider.capabilities?.safeProfileMediaDelete === true,
  });

  return {
    capabilities,
    async createPresignedUpload(input) {
      requireCapability(capabilities.profileMediaWrite, "write");
      requireMethod(provider.createPresignedUpload, "presigned upload");
      return provider.createPresignedUpload(input);
    },
    async createPresignedRead(key) {
      requireCapability(capabilities.signedRead, "signed read");
      requireMethod(provider.createPresignedRead, "signed read");
      return provider.createPresignedRead({
        key,
        expiresIn: PROFILE_MEDIA_READ_TTL_SECONDS,
      });
    },
    async readObject(key, maxBytes = PROFILE_MEDIA_MAX_BYTES) {
      if (!capabilities.signedRead && !capabilities.authenticatedRead) {
        throw unavailable("private read");
      }
      requireMethod(provider.readObject, "private read");
      const boundedMaxBytes = validateMaxBytes(maxBytes);
      return provider.readObject(key, { maxBytes: boundedMaxBytes });
    },
    async putObject(key, body, contentType, options) {
      requireCapability(capabilities.profileMediaWrite, "write");
      requireMethod(provider.putObject, "write");
      if (Buffer.byteLength(body) > PROFILE_MEDIA_MAX_BYTES) {
        throw new StorageOperationError("profile media size validation");
      }
      return provider.putObject(key, body, contentType, options);
    },
    async inspect(key) {
      requireCapability(capabilities.profileMediaWrite, "inspection");
      requireMethod(provider.inspect, "inspection");
      return provider.inspect(key);
    },
    async promoteObject(sourceKey, destinationKey, options) {
      requireCapability(capabilities.profileMediaWrite, "promotion");
      if (options?.deleteSource === true) {
        requireCapability(capabilities.safeProfileMediaDelete, "safe source delete");
      }
      requireMethod(provider.promoteObject, "promotion");
      return provider.promoteObject(sourceKey, destinationKey, options);
    },
    async deleteObject(key) {
      requireCapability(capabilities.profileMediaWrite, "delete");
      requireCapability(capabilities.safeProfileMediaDelete, "safe delete");
      requireMethod(provider.deleteObject, "delete");
      return provider.deleteObject(key);
    },
  };
}

export const profileMediaStorage = createProfileMediaStorage(storageProvider);

function validateMaxBytes(maxBytes) {
  const parsed = Number(maxBytes);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > PROFILE_MEDIA_MAX_BYTES) {
    throw new StorageOperationError("profile media size validation");
  }
  return parsed;
}

function requireCapability(available, operation) {
  if (!available) throw unavailable(operation);
}

function requireMethod(method, operation) {
  if (typeof method !== "function") throw unavailable(operation);
}

function unavailable(operation) {
  return new StorageOperationError(`profile media ${operation} not available`);
}
