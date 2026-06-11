import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const STORAGE_DIRECTORY = fileURLToPath(
  new URL("../../storage", import.meta.url),
);

export async function ensureStorageReady() {
  await access(STORAGE_DIRECTORY, constants.R_OK);
}

export function toStorageUrl(req, value) {
  return buildPublicAssetUrl(req, value);
}

export function buildPublicAssetUrl(req, assetKey) {
  const normalizedAssetKey = normalizeAssetKey(assetKey);
  const publicStorageBaseUrl =
    normalizeBaseUrl(process.env.PUBLIC_STORAGE_BASE_URL) ??
    getLocalStorageBaseUrl(req);

  return `${publicStorageBaseUrl}/${normalizedAssetKey}`;
}

export function normalizeAssetKey(value) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error("Asset key must be a non-empty string");
  }

  if (/^https?:\/\//i.test(value) || value.startsWith("//")) {
    throw new Error("Asset key must not be an absolute URL");
  }

  if (value.includes("\\")) {
    throw new Error("Asset key must use forward slashes");
  }

  const trimmedValue = value.trim().replace(/^\/+/, "").replace(/^storage\/+/i, "");
  const segments = trimmedValue.split("/").filter(Boolean);

  if (segments.length === 0) {
    throw new Error("Asset key must not be empty");
  }

  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new Error("Asset key must not contain path traversal segments");
  }

  return segments.join("/");
}

function normalizeBaseUrl(value) {
  const normalizedValue = (value ?? "").trim().replace(/\/+$/, "");
  return normalizedValue.length > 0 ? normalizedValue : null;
}

function getLocalStorageBaseUrl(req) {
  if (!req) {
    throw new Error(
      "PUBLIC_STORAGE_BASE_URL is required when a request context is unavailable",
    );
  }

  return `${req.protocol}://${req.get("host")}/storage`;
}
