import "dotenv/config";
import { open, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createAdminClient } from "../../scripts/lib/adminClient.js";
import { storageConfig } from "../src/lib/storageProvider.js";
import { validateStorageKey } from "../src/lib/storageKey.js";

export const PILOT_KEY = "products/binh-hoa/models/model-v1.glb";

export async function inspectPilotFile(filePath) {
  const key = validateStorageKey(PILOT_KEY);
  const details = await stat(filePath);
  if (!details.isFile()) throw new Error("Pilot path must point to a file");
  const handle = await open(filePath, "r");
  try {
    const header = Buffer.alloc(12);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    if (bytesRead < 12 || header.subarray(0, 4).toString("ascii") !== "glTF") {
      throw new Error("Pilot file does not have a valid GLB magic header");
    }
    const version = header.readUInt32LE(4);
    if (version !== 2) {
      throw new Error(`Pilot GLB must use glTF version 2, received version ${version}`);
    }
    const declaredLength = header.readUInt32LE(8);
    if (declaredLength !== details.size) {
      throw new Error(`GLB declared length ${declaredLength} does not match actual length ${details.size}`);
    }
    if (details.size > storageConfig.maxBytesByKind.MODEL) {
      throw new Error("Pilot file exceeds ASSET_MAX_MODEL_BYTES");
    }
    return {
      dryRun: true,
      file: path.resolve(filePath),
      key,
      kind: "MODEL",
      contentType: "model/gltf-binary",
      sizeBytes: details.size,
      gltfVersion: version,
    };
  } finally {
    await handle.close();
  }
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const filePath = readFlag(argv, "--file");
  if (!filePath) throw new Error("--file is required");
  const execute = argv.includes("--execute");
  const confirmed = argv.includes("--confirm-r2-upload");
  if (execute !== confirmed) {
    throw new Error("Execute mode requires both --execute and --confirm-r2-upload");
  }

  const manifest = await inspectPilotFile(filePath);
  if (!execute) {
    console.log(JSON.stringify(manifest, null, 2));
    return manifest;
  }

  if (storageConfig.provider !== "r2") throw new Error("Execute mode requires STORAGE_PROVIDER=r2");
  if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD || !env.PILOT_ADMIN_API_BASE_URL) {
    throw new Error("Execute mode requires ADMIN_USERNAME, ADMIN_PASSWORD, and PILOT_ADMIN_API_BASE_URL");
  }
  return executeUpload(manifest, env);
}

async function executeUpload(manifest, env) {
  const base = env.PILOT_ADMIN_API_BASE_URL.replace(/\/+$/, "");
  const { adminFetch } = createAdminClient({ apiBase: base, username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD });
  const create = await adminJson(adminFetch, "/api/admin/uploads", {
    method: "POST",
    body: JSON.stringify({
      key: manifest.key,
      kind: manifest.kind,
      filename: path.basename(manifest.file),
      declaredSizeBytes: manifest.sizeBytes,
      declaredContentType: manifest.contentType,
    }),
  });
  const file = await open(manifest.file, "r");
  try {
    const response = await fetch(create.upload.url, {
      method: create.upload.method,
      headers: create.upload.headers,
      body: file.createReadStream(),
      duplex: "half",
    });
    if (!response.ok) throw new Error(`R2 upload failed with status ${response.status}`);
  } finally {
    await file.close();
  }
  return adminJson(adminFetch, `/api/admin/uploads/${encodeURIComponent(create.asset.id)}/complete`, {
    method: "POST",
  });
}

async function adminJson(adminFetch, path, options) {
  const response = await adminFetch(path, options);
  if (!response.ok) throw new Error(response.body?.message ?? `Request failed with status ${response.status}`);
  return response.body;
}

function readFlag(argv, name) {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : null;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
