// R2 cleanup migration: strip hash suffixes from model/HDR keys and merge
// true content-duplicate files into one canonical key. Same script is run
// against local and production DATABASE_URL in turn (set env before invoking,
// see runLocal.js / runProd.js). Bucket is shared between both, so the R2
// copy step is idempotent (skips if destination already exists) — only the
// DB-repoint step actually differs per run.
//
// Usage: node r2rename.js [--execute] [--cleanup]
//   (no flag)   dry run: prints what would happen, no writes
//   --execute   copies R2 objects + repoints DB rows to new keys (leaves old
//               keys in place)
//   --cleanup   deletes old keys from R2 + orphaned duplicate Asset rows —
//               only call this after --execute has been run successfully
//               against BOTH local and production and both verified live

import { S3Client, CopyObjectCommand, HeadObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import prisma from "./src/lib/prisma.js";
import { storageProvider } from "./src/lib/storageProvider.js";

const s3 = new S3Client({
  region: "auto",
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});
const BUCKET = process.env.R2_BUCKET_NAME;

const MODEL_GROUPS = [
  ["cayvanen.glb", "cayvanen-7650c355-cd8ee20b.glb", "cayvanen-dc58ad6c-8c5fc543.glb"],
  ["chaucay.glb", "chaucay-159d1d23-866d6fad.glb", null],
  ["demo-antiquecamera.glb", "demo-antiquecamera-65b94d27.glb", null],
  ["demo-avocado.glb", "demo-avocado-d5ec1c89.glb", null],
  ["demo-barramundifish.glb", "demo-barramundifish-af198b1d.glb", null],
  ["demo-boombox.glb", "demo-boombox-fdcf0e2b.glb", null],
  ["demo-boombox-night.glb", "demo-boombox-night-08c15bee.glb", null],
  ["demo-carpaint.glb", "demo-carpaint-07e779dc.glb", null],
  ["demo-corset.glb", "demo-corset-8c6d7203.glb", null],
  ["demo-dragon.glb", "demo-dragon-40ad24f1.glb", null],
  ["demo-fox.glb", "demo-fox-782371cd.glb", null],
  ["demo-glassvaseflowers.glb", "demo-glassvaseflowers-ba96e756.glb", null],
  ["demo-lantern.glb", "demo-lantern-918ace4f.glb", null],
  ["demo-teacup.glb", "demo-teacup-08ed5185.glb", null],
  ["demo-toycar.glb", "demo-toycar-06ccd420.glb", null],
  ["demo-toycar-racing.glb", "demo-toycar-racing-1efc4d31.glb", null],
  ["demo-waterbottle.glb", "demo-waterbottle-efbc5271.glb", null],
  ["demo-wickerbasket.glb", "demo-wickerbasket-52e4779b.glb", null],
  ["den.glb", "den-07517eeb-cb226405.glb", "den-2a0017af-c504709c.glb"],
  ["file-cabinets-freepoly-org.glb", "file-cabinets-freepoly-org-77e3f8ba-cbdc882e.glb", null],
  ["giaphong1.glb", "giaphong1-02b70a5b-dff0223e.glb", "giaphong1-d7e7c2aa-6b0c50b5.glb"],
  ["giaphong3.glb", "giaphong3-52bf6b4d-c644b0ca.glb", "giaphong3-89899f11-64075cf6.glb"],
  ["giaphong4.glb", "giaphong4-d610d64b-55f55a79.glb", "giaphong4-e1b354f3-7247c85b.glb"],
  ["giaphong5.glb", "giaphong5-28a7b73d-18d53add.glb", "giaphong5-5dde5127-c5027487.glb"],
  ["giaphong6.glb", "giaphong6-55637ec3-b278f610.glb", "giaphong6-cce81532-fcbd504d.glb"],
  ["orion-skylark-gt-1.glb", "orion-skylark-gt-1-b2d462e3.glb", null],
  ["room.glb", "room-65a95eb5-10f4350e.glb", null],
  ["sofa.glb", "sofa-9e22b267-5a25da77.glb", "sofa-e5ef58e5-8110f6c4.glb"],
  ["studio-2.glb", "studio-2-26a4905d-e82688d6.glb", "studio-2-5b5b734c-3a2480d3.glb"],
  ["studio-2-v2.glb", "studio-2-3fea8108-9a5d8cc9.glb", null],
  ["studio-2-v3.glb", "studio-2-4e50e7c6-7d8401a1.glb", null],
].map(([name, keep, dup]) => ({
  newKey: `models/${name}`,
  keepKey: `models/${keep}`,
  dupKey: dup ? `models/${dup}` : null,
  kind: "MODEL",
}));

const HDR_GROUPS = [
  ["demo-studio-small-08.hdr", "demo-studio-small-08-362c6519.hdr", "demo-studio-small-08-5831ae9f.hdr"],
].map(([name, keep, dup]) => ({
  newKey: `environments/${name}`,
  keepKey: `environments/${keep}`,
  dupKey: dup ? `environments/${dup}` : null,
  kind: "HDR",
}));

const GROUPS = [...MODEL_GROUPS, ...HDR_GROUPS];

const JSON_SCAN_TARGETS = [
  { model: "product", field: "environmentConfig" },
  { model: "product", field: "floorConfig" },
  { model: "product", field: "lightingConfig" },
  { model: "product", field: "cameraConfig" },
  { model: "product", field: "introConfig" },
  { model: "productDraft", field: "configSnapshot" },
  { model: "productPublishedConfig", field: "configSnapshot" },
  { model: "showroomDraft", field: "configSnapshot" },
  { model: "showroomPublishedConfig", field: "configSnapshot" },
];

const args = new Set(process.argv.slice(2));
const EXECUTE = args.has("--execute");
const CLEANUP = args.has("--cleanup");
const dbLabel = () => (process.env.DATABASE_URL.includes("localhost") ? "LOCAL" : "REMOTE");

async function headExists(key) {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return true;
  } catch (err) {
    if (err.$metadata?.httpStatusCode === 404 || err.name === "NotFound") return false;
    throw err;
  }
}

async function copyKey(sourceKey, destKey) {
  const exists = await headExists(destKey);
  if (exists) {
    console.log(`  [skip-copy] ${destKey} already exists`);
    return;
  }
  console.log(`  [copy] ${sourceKey} -> ${destKey}`);
  if (EXECUTE) {
    await s3.send(
      new CopyObjectCommand({
        Bucket: BUCKET,
        CopySource: `${BUCKET}/${encodeURIComponent(sourceKey)}`,
        Key: destKey,
      }),
    );
  }
}

async function scanAndFixJsonRefs(oldKey, newKey) {
  let hits = 0;
  for (const target of JSON_SCAN_TARGETS) {
    const delegate = prisma[target.model];
    if (!delegate) continue;
    const rows = await delegate.findMany({ select: { id: true, [target.field]: true } });
    for (const row of rows) {
      const raw = row[target.field];
      if (!raw) continue;
      const text = JSON.stringify(raw);
      if (!text.includes(oldKey)) continue;
      hits += 1;
      console.log(`  [json-ref] ${target.model}.${target.field} id=${row.id} contains "${oldKey}"`);
      if (EXECUTE) {
        const fixed = JSON.parse(text.split(oldKey).join(newKey));
        await delegate.update({ where: { id: row.id }, data: { [target.field]: fixed } });
        console.log(`    -> rewritten to "${newKey}"`);
      }
    }
  }
  return hits;
}

async function repointGroup(group) {
  console.log(`\n=== ${group.kind} ${group.newKey} ===`);
  await copyKey(group.keepKey, group.newKey);

  const keepAsset = await prisma.asset.findUnique({ where: { key: group.keepKey } });
  if (!keepAsset) {
    console.log(`  [warn] no Asset row for keep key ${group.keepKey} in this DB (may not exist here) — skipping DB repoint`);
  } else {
    console.log(`  [asset] retargeting Asset ${keepAsset.id} key ${group.keepKey} -> ${group.newKey}`);
    if (EXECUTE) {
      await prisma.asset.update({ where: { id: keepAsset.id }, data: { key: group.newKey } });
    }
    if (group.kind === "MODEL") {
      const products = await prisma.product.findMany({ where: { modelUrl: group.keepKey } });
      for (const p of products) {
        console.log(`  [product] ${p.id} modelUrl ${group.keepKey} -> ${group.newKey}`);
        if (EXECUTE) await prisma.product.update({ where: { id: p.id }, data: { modelUrl: group.newKey } });
      }
    } else {
      const envs = await prisma.environment.findMany({ where: { hdrUrl: group.keepKey } });
      for (const e of envs) {
        console.log(`  [environment] ${e.id} hdrUrl ${group.keepKey} -> ${group.newKey}`);
        if (EXECUTE) await prisma.environment.update({ where: { id: e.id }, data: { hdrUrl: group.newKey } });
      }
    }
  }

  if (group.dupKey) {
    await copyKeyNoop(group.dupKey); // dup content is byte-identical to keep; new key already has it
    const dupAsset = await prisma.asset.findUnique({ where: { key: group.dupKey } });
    if (dupAsset && keepAsset) {
      console.log(`  [merge] retargeting references from dup Asset ${dupAsset.id} (${group.dupKey}) -> surviving Asset ${keepAsset.id}`);
      const dupProducts = await prisma.product.findMany({ where: { modelAssetId: dupAsset.id } });
      for (const p of dupProducts) {
        console.log(`  [product] ${p.id} modelAssetId ${dupAsset.id} -> ${keepAsset.id}, modelUrl -> ${group.newKey}`);
        if (EXECUTE) await prisma.product.update({ where: { id: p.id }, data: { modelAssetId: keepAsset.id, modelUrl: group.newKey } });
      }
      const dupEnvs = await prisma.environment.findMany({ where: { hdrAssetId: dupAsset.id } });
      for (const e of dupEnvs) {
        console.log(`  [environment] ${e.id} hdrAssetId ${dupAsset.id} -> ${keepAsset.id}, hdrUrl -> ${group.newKey}`);
        if (EXECUTE) await prisma.environment.update({ where: { id: e.id }, data: { hdrAssetId: keepAsset.id, hdrUrl: group.newKey } });
      }
      const dupPlacements = await prisma.showroomPlacement.findMany({ where: { assetId: dupAsset.id } }).catch(() => []);
      for (const pl of dupPlacements) {
        console.log(`  [placement] ${pl.id} assetId ${dupAsset.id} -> ${keepAsset.id}`);
        if (EXECUTE) await prisma.showroomPlacement.update({ where: { id: pl.id }, data: { assetId: keepAsset.id } });
      }
    } else if (dupAsset) {
      console.log(`  [warn] dup asset ${group.dupKey} exists in this DB but no surviving keep asset found here`);
    }
  }

  let hits = await scanAndFixJsonRefs(group.keepKey, group.newKey);
  if (group.dupKey) hits += await scanAndFixJsonRefs(group.dupKey, group.newKey);
  if (hits > 0) console.log(`  [!] ${hits} raw JSON reference(s) to old key(s) found${EXECUTE ? " and rewritten" : " (dry run, not rewritten)"}`);
}

async function copyKeyNoop() {
  // dup key content already copied as `keepKey` -> newKey (byte-identical,
  // verified via checksum before this script was written); nothing to copy.
}

async function cleanupOldKeys() {
  console.log("\n=== CLEANUP: verifying no remaining references before deleting old keys ===");
  for (const group of GROUPS) {
    for (const oldKey of [group.keepKey, group.dupKey].filter(Boolean)) {
      const assetHit = await prisma.asset.findUnique({ where: { key: oldKey } });
      const productHit = await prisma.product.findFirst({ where: { modelUrl: oldKey } });
      const envHit = await prisma.environment.findFirst({ where: { hdrUrl: oldKey } });
      if (assetHit || productHit || envHit) {
        console.log(`  [blocked] ${oldKey} still referenced in THIS db (asset=${!!assetHit} product=${!!productHit} env=${!!envHit}) — not deleting`);
        continue;
      }
      const stillExists = await headExists(oldKey);
      if (!stillExists) {
        console.log(`  [ok] ${oldKey} already gone from R2`);
        continue;
      }
      console.log(`  [delete] ${oldKey}`);
      if (EXECUTE) {
        await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: oldKey }));
      }
    }
  }
}

async function main() {
  console.log(`Target DB: ${dbLabel()} (${process.env.DATABASE_URL.replace(/:[^:@]+@/, ":***@")})`);
  console.log(`Mode: ${CLEANUP ? "CLEANUP" : EXECUTE ? "EXECUTE" : "DRY RUN"}`);

  if (CLEANUP) {
    await cleanupOldKeys();
  } else {
    for (const group of GROUPS) {
      await repointGroup(group);
    }
  }
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
