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
  if (/^https?:\/\//i.test(value)) {
    return value;
  }

  const storagePath = value.startsWith("/storage/")
    ? value
    : `/storage/${value.replace(/^\/+/, "")}`;

  const publicStorageBaseUrl = normalizeBaseUrl(
    process.env.PUBLIC_STORAGE_BASE_URL,
  );

  if (publicStorageBaseUrl) {
    return `${publicStorageBaseUrl}${storagePath}`;
  }

  return `${req.protocol}://${req.get("host")}${storagePath}`;
}

function normalizeBaseUrl(value) {
  return (value ?? "").trim().replace(/\/+$/, "");
}
