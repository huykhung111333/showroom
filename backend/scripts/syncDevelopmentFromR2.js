#!/usr/bin/env node
import "dotenv/config";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const PRODUCT_PATTERN =
  /^public\/products\/([a-z0-9]+(?:-[a-z0-9]+)*)\/model\/original\.glb$/;
const PRODUCT_FLAT_PATTERN = /^models\/([a-z0-9]+(?:-[a-z0-9]+)*)\.glb$/;
const HDR_PATTERN = /^environments\/(.+)\.hdr$/;

export async function main(argv = process.argv.slice(2), dependencies = {}) {
  const execute = argv.includes("--execute");
  const confirmed = argv.includes("--confirm-development-reset");
  const inventoryPath = option(argv, "--inventory-file");
  const publicBaseUrl = (
    option(argv, "--public-base-url") ??
    process.env.R2_PUBLIC_BASE_URL ??
    ""
  ).replace(/\/+$/, "");
  const db = dependencies.prisma ?? (await import("../src/lib/prisma.js")).default;
  const fetchImpl = dependencies.fetchImpl ?? fetch;

  if (!inventoryPath) throw new Error("--inventory-file is required");
  if (!publicBaseUrl) throw new Error("--public-base-url or R2_PUBLIC_BASE_URL is required");
  if (execute && !confirmed) {
    throw new Error("--execute requires --confirm-development-reset");
  }

  const identity = await getDatabaseIdentity(db);
  assertDevelopmentDatabase(identity, process.env.NODE_ENV);
  const inventory = JSON.parse(await readFile(inventoryPath, "utf8")).objects ?? [];
  const discovered = discoverObjects(inventory);
  const verified = [];
  const discovery = { products: [], environments: [], skipped: [...discovered.skipped] };

  for (const object of [...discovered.products, ...discovered.environments]) {
    try {
      const result = await verifyPublicObject(object, publicBaseUrl, fetchImpl);
      verified.push(result);
      if (object.kind === "MODEL") discovery.products.push(object);
      else discovery.environments.push(object);
    } catch (error) {
      discovery.skipped.push({ key: object.key, reason: error.message });
    }
  }

  const plan = {
    identity,
    execute,
    products: discovery.products,
    environments: discovery.environments,
    skipped: discovery.skipped,
    verified,
  };

  printPlan(plan);
  if (!execute) return plan;

  await rebuildDatabase(db, discovery, verified);
  const result = await inventoryDatabase(db);
  printInventory(result);
  return { ...plan, result };
}

export function discoverObjects(objects) {
  const products = [];
  const environments = [];
  const skipped = [];
  const environmentIds = new Set();

  for (const object of [...objects].sort((a, b) => a.key.localeCompare(b.key))) {
    const productMatch =
      object.key.match(PRODUCT_PATTERN) ?? object.key.match(PRODUCT_FLAT_PATTERN);
    if (productMatch) {
      products.push({ ...object, id: productMatch[1], kind: "MODEL" });
      continue;
    }

    const hdrMatch = object.key.match(HDR_PATTERN);
    if (hdrMatch) {
      const id = environmentIdForKey(object.key, hdrMatch[1]);
      if (!id || environmentIds.has(id)) {
        skipped.push({
          key: object.key,
          reason: id ? `duplicate environment id "${id}"` : "invalid environment path",
        });
        continue;
      }
      environmentIds.add(id);
      environments.push({ ...object, id, kind: "HDR" });
      continue;
    }

    if (object.key.endsWith(".glb") || object.key.endsWith(".hdr")) {
      skipped.push({ key: object.key, reason: "non-canonical runtime asset path" });
    }
  }

  return { products, environments, skipped };
}

async function verifyPublicObject(object, publicBaseUrl, fetchImpl) {
  const url = `${publicBaseUrl}/${object.key}`;
  const head = await fetchImpl(url, { method: "HEAD" });
  if (!head.ok) throw new Error(`${object.key} is not publicly readable (HTTP ${head.status})`);
  const sizeBytes = Number(head.headers.get("content-length") ?? object.size ?? 0);
  const range = await fetchImpl(url, { headers: { Range: "bytes=0-15" } });
  if (!range.ok) throw new Error(`${object.key} does not support a readable range request`);
  const header = Buffer.from(await range.arrayBuffer());

  if (object.kind === "MODEL") {
    if (header.subarray(0, 4).toString("ascii") !== "glTF") {
      throw new Error(`${object.key} has an invalid GLB magic header`);
    }
    if (header.length < 12 || header.readUInt32LE(4) !== 2) {
      throw new Error(`${object.key} is not a GLB version 2 asset`);
    }
    if (sizeBytes && header.readUInt32LE(8) !== sizeBytes) {
      throw new Error(`${object.key} GLB declared length does not match public size`);
    }
  } else {
    const magic = header.toString("ascii");
    if (!magic.startsWith("#?RADIANCE") && !magic.startsWith("#?RGBE")) {
      throw new Error(`${object.key} has an invalid HDR magic header`);
    }
  }

  return {
    ...object,
    url,
    sizeBytes,
    mimeType: head.headers.get("content-type") ?? "application/octet-stream",
    etag: head.headers.get("etag")?.replace(/^"|"$/g, "") ?? null,
  };
}

async function rebuildDatabase(db, discovery, verified) {
  const productIds = discovery.products.map((object) => object.id);
  const environmentIds = discovery.environments.map((object) => object.id);
  const assetKeys = verified.map((object) => object.key);
  const defaultEnvironmentId = discovery.environments[0]?.id ?? null;

  await db.$transaction(async (tx) => {
    await tx.product.deleteMany({ where: { id: { notIn: productIds } } });
    await tx.environment.deleteMany({ where: { id: { notIn: environmentIds } } });

    for (const object of verified) {
      await tx.asset.upsert({
        where: { key: object.key },
        update: readyAssetData(object),
        create: { key: object.key, kind: object.kind, ...readyAssetData(object) },
      });
    }

    for (const object of discovery.products) {
      const asset = await tx.asset.findUniqueOrThrow({ where: { key: object.key } });
      const config = productConfig(object.id);
      await tx.product.upsert({
        where: { id: object.id },
        update: {
          name: titleFromId(object.id),
          modelUrl: object.key,
          modelAssetId: asset.id,
          status: "PUBLISHED",
          publishedAt: new Date(),
          defaultColorId: config.color.id,
          defaultMaterialId: config.material.id,
        },
        create: {
          id: object.id,
          name: titleFromId(object.id),
          modelUrl: object.key,
          modelAssetId: asset.id,
          status: "PUBLISHED",
          publishedAt: new Date(),
          defaultColorId: config.color.id,
          defaultMaterialId: config.material.id,
        },
      });
      await tx.tourStep.deleteMany({ where: { productId: object.id } });
      await tx.hotspot.deleteMany({ where: { productId: object.id } });
      await tx.productColor.deleteMany({ where: { productId: object.id } });
      await tx.productMaterial.deleteMany({ where: { productId: object.id } });
      await tx.productColor.create({ data: { ...config.color, productId: object.id } });
      await tx.productMaterial.create({ data: { ...config.material, productId: object.id } });
      await tx.hotspot.create({ data: { ...config.hotspot, productId: object.id } });
      await tx.tourStep.create({ data: { ...config.step, productId: object.id } });
    }

    await tx.environment.updateMany({ data: { isDefault: false } });
    for (const object of discovery.environments) {
      const asset = await tx.asset.findUniqueOrThrow({ where: { key: object.key } });
      await tx.environment.upsert({
        where: { id: object.id },
        update: {
          name: titleFromId(object.id),
          hdrUrl: object.key,
          hdrAssetId: asset.id,
          ambientIntensity: 0.8,
          directionalIntensity: 1.2,
          directionalPosition: [4, 6, 4],
          isDefault: object.id === defaultEnvironmentId,
          ...(object.id === defaultEnvironmentId ? { status: "PUBLIC" } : {}),
        },
        create: {
          id: object.id,
          name: titleFromId(object.id),
          hdrUrl: object.key,
          hdrAssetId: asset.id,
          status: "PUBLIC",
          ambientIntensity: 0.8,
          directionalIntensity: 1.2,
          directionalPosition: [4, 6, 4],
          isDefault: object.id === defaultEnvironmentId,
        },
      });
    }

    await tx.asset.deleteMany({ where: { key: { notIn: assetKeys } } });
  });
}

function readyAssetData(object) {
  return {
    status: "READY",
    mimeType: object.mimeType,
    sizeBytes: BigInt(object.sizeBytes),
    checksum: object.etag,
    metadata: { source: "r2", publicUrl: object.url },
    validationErrors: null,
    lastValidatedAt: new Date(),
  };
}

function productConfig(id) {
  const color = { id: `${id}-color-default`, label: "Default", preserveOriginal: true };
  const material = {
    id: `${id}-material-default`,
    label: "Default",
    preserveOriginal: true,
  };
  const hotspot = {
    id: `${id}-overview`,
    title: "Product overview",
    description: "A complete view of the product.",
    markerPosition: [0, 0.5, 0],
    cameraPosition: [0, 1.5, 3],
    target: [0, 0.5, 0],
  };
  const step = {
    id: `${id}-tour-overview`,
    order: 0,
    hotspotId: hotspot.id,
    title: "Product overview",
    description: "Explore the product from its primary angle.",
    cameraPosition: [0, 1.5, 3],
    target: [0, 0.5, 0],
    duration: 3,
  };
  return { color, material, hotspot, step };
}

async function getDatabaseIdentity(db) {
  const [row] = await db.$queryRaw`
    SELECT current_database() AS database,
           current_user AS username,
           inet_server_addr()::text AS server_addr,
           inet_server_port() AS server_port
  `;
  return row;
}

function assertDevelopmentDatabase(identity, nodeEnv) {
  const localHosts = new Set(["127.0.0.1", "::1/128", "::1"]);
  if (
    nodeEnv === "production" ||
    !localHosts.has(identity.server_addr) ||
    /prod|production/i.test(identity.database)
  ) {
    throw new Error(`Refusing destructive sync for non-development database "${identity.database}"`);
  }
}

async function inventoryDatabase(db) {
  const [products, environments, assets] = await Promise.all([
    db.product.findMany({
      orderBy: { id: "asc" },
      select: { id: true, status: true, modelUrl: true, modelAsset: { select: { status: true } } },
    }),
    db.environment.findMany({
      orderBy: { hdrUrl: "asc" },
      select: { id: true, hdrUrl: true, isDefault: true, hdrAsset: { select: { status: true } } },
    }),
    db.asset.findMany({ orderBy: { key: "asc" }, select: { key: true, kind: true, status: true } }),
  ]);
  return { products, environments, assets };
}

function environmentIdForKey(key, withoutExtension) {
  const segments = withoutExtension.split("/");
  const candidate = segments.length > 1 ? segments[0] : segments[0];
  return candidate
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/_+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function titleFromId(id) {
  return id
    .split(/[-_]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function option(argv, name) {
  const index = argv.indexOf(name);
  return index === -1 ? null : argv[index + 1];
}

function printPlan(plan) {
  console.log(`Database: ${plan.identity.username}@${plan.identity.server_addr}/${plan.identity.database}`);
  console.log(`Mode: ${plan.execute ? "EXECUTE" : "DRY RUN"}`);
  console.log(`Verified products: ${plan.products.length}`);
  console.log(`Verified environments: ${plan.environments.length}`);
  for (const item of plan.skipped) console.log(`Skipped ${item.key}: ${item.reason}`);
}

function printInventory(result) {
  console.log(JSON.stringify(result, null, 2));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
