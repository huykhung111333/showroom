import { InvalidStorageKeyError } from "./storageErrors.js";

const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function validateStorageKey(value) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new InvalidStorageKeyError("Asset key must be a non-empty string");
  }

  const key = value.trim();
  if (/^https?:\/\//i.test(key) || key.startsWith("//")) {
    throw new InvalidStorageKeyError("Asset key must not be an absolute URL");
  }
  if (key.startsWith("/") || /^[A-Za-z]:[\\/]/.test(key)) {
    throw new InvalidStorageKeyError("Asset key must be a relative path");
  }
  if (key.includes("\\")) {
    throw new InvalidStorageKeyError("Asset key must use forward slashes");
  }

  const segments = key.split("/");
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new InvalidStorageKeyError("Asset key must not contain path traversal segments");
  }
  if (
    segments.length === 0 ||
    segments.some((segment) => segment.length === 0 || !SAFE_SEGMENT.test(segment))
  ) {
    throw new InvalidStorageKeyError("Asset key contains an unsafe path segment");
  }

  return segments.join("/");
}
