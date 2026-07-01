#!/usr/bin/env node
/**
 * optimizeAssets.js
 *
 * Batch-optimizes large assets stored in local or R2 storage.
 *
 * For each oversized READY asset:
 *   1. Downloads the file to a temp path
 *   2. Saves a backup at {base}.original{ext} (never overwrites existing backup)
 *   3. Runs the optimizer:
 *      - MODEL (.glb): gltf-transform pipeline (dedup, prune, weld, quantize)
 *      - HDR   (.hdr): ffmpeg resize to 2048×1024 (skipped if ffmpeg not found)
 *   4. Compares sizes; skips if saving < --min-saving percent
 *   5. Re-uploads optimized file to the same key
 *   6. Updates asset.sizeBytes in DB
 *
 * Flags:
 *   --dry-run          Preview what would happen (no changes written)
 *   --kind MODEL|HDR   Process only this asset kind (default: ALL)
 *   --min-saving N     Skip if size reduction < N% (default: 20)
 *
 * Usage:
 *   node scripts/optimizeAssets.js --dry-run
 *   node scripts/optimizeAssets.js --kind MODEL
 *   STORAGE_PROVIDER=r2 node scripts/optimizeAssets.js --dry-run
 */
import "dotenv/config";
import { execSync, spawnSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";

// ── CLI args ──────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const KIND_FILTER = (() => {
  const idx = args.indexOf("--kind");
  return idx !== -1 ? args[idx + 1]?.toUpperCase() : "ALL";
})();
const MIN_SAVING = (() => {
  const idx = args.indexOf("--min-saving");
  return idx !== -1 ? Number(args[idx + 1]) : 20;
})();

const THRESHOLDS_BYTES = { HDR: 8 * 1024 * 1024, MODEL: 10 * 1024 * 1024 };

// ── Storage imports ───────────────────────────────────────────────────────────

const [
  { default: prisma },
  { storageProvider, storageConfig },
  { STORAGE_DIRECTORY },
] = await Promise.all([
  import("../src/lib/prisma.js"),
  import("../src/lib/storageProvider.js"),
  import("../src/lib/storageProviders/localStorageProvider.js"),
]);

// ── Low-level read/write — bypasses the provider abstraction for full files ───

async function downloadFile(key, destPath) {
  if (storageConfig.provider === "local") {
    const src = path.resolve(STORAGE_DIRECTORY, ...key.split("/"));
    const data = await readFile(src);
    await writeFile(destPath, data);
  } else {
    // R2: use S3 SDK directly (storageProvider doesn't expose full-object GET)
    const { GetObjectCommand, S3Client } = await import("@aws-sdk/client-s3");
    const cfg = storageConfig.r2;
    const client = new S3Client({
      region: "auto",
      endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    });
    const { Body } = await client.send(new GetObjectCommand({ Bucket: cfg.bucketName, Key: key }));
    const out = createWriteStream(destPath);
    await pipeline(Body, out);
  }
}

async function uploadFile(key, srcPath, contentType) {
  const data = await readFile(srcPath);
  if (storageConfig.provider === "local") {
    const dest = path.resolve(STORAGE_DIRECTORY, ...key.split("/"));
    await writeFile(dest, data);
  } else {
    const { PutObjectCommand, S3Client } = await import("@aws-sdk/client-s3");
    const cfg = storageConfig.r2;
    const client = new S3Client({
      region: "auto",
      endpoint: `https://${cfg.accountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    });
    await client.send(
      new PutObjectCommand({ Bucket: cfg.bucketName, Key: key, Body: data, ContentType: contentType }),
    );
  }
}

// ── ffmpeg detection ──────────────────────────────────────────────────────────

function detectFfmpeg() {
  try {
    const cmd = process.platform === "win32" ? "where ffmpeg" : "which ffmpeg";
    execSync(cmd, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const FFMPEG_AVAILABLE = detectFfmpeg();

// ── Helpers ───────────────────────────────────────────────────────────────────

function toMb(bytes) {
  return (bytes / 1024 / 1024).toFixed(2);
}

function pctSaved(before, after) {
  return ((before - after) / before) * 100;
}

// ── GLB optimizer ─────────────────────────────────────────────────────────────

async function optimizeGlb(inputPath, outputPath) {
  const { NodeIO } = await import("@gltf-transform/core");
  const { dedup, prune, quantize, weld } = await import("@gltf-transform/functions");
  const { KHRONOS_EXTENSIONS } = await import("@gltf-transform/extensions");

  const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS);
  const doc = await io.read(inputPath);
  const before = summarizeGlbDocument(doc);
  await doc.transform(dedup(), prune(), weld(), quantize());
  const after = summarizeGlbDocument(doc);
  await io.write(outputPath, doc);
  return { before, after };
}

function summarizeGlbDocument(doc) {
  const root = doc.getRoot();
  const meshes = root.listMeshes();
  const primitives = meshes.flatMap((mesh) => mesh.listPrimitives());
  const triangles = primitives.reduce((sum, primitive) => {
    const indices = primitive.getIndices();
    const position = primitive.getAttribute("POSITION");
    const vertexCount = indices?.getCount?.() ?? position?.getCount?.() ?? 0;
    return sum + Math.floor(vertexCount / 3);
  }, 0);
  return {
    meshes: meshes.length,
    primitives: primitives.length,
    textures: root.listTextures().length,
    triangles,
  };
}

// ── HDR optimizer ─────────────────────────────────────────────────────────────

function optimizeHdr(inputPath, outputPath) {
  const result = spawnSync(
    "ffmpeg",
    ["-y", "-i", inputPath, "-vf", "scale=2048:1024", outputPath],
    { stdio: "pipe" },
  );
  return result.status === 0;
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function run() {
  const kinds = KIND_FILTER === "ALL" ? ["MODEL", "HDR"] : [KIND_FILTER];

  const assets = await prisma.asset.findMany({
    where: { status: "READY", kind: { in: kinds } },
    orderBy: { sizeBytes: "desc" },
  });

  const oversized = assets.filter((a) => {
    const threshold = THRESHOLDS_BYTES[a.kind];
    return threshold && a.sizeBytes != null && a.sizeBytes > threshold;
  });

  if (oversized.length === 0) {
    console.log("✓ No oversized assets found. Nothing to optimize.");
    return;
  }

  console.log(
    `\n${DRY_RUN ? "[DRY RUN] " : ""}Found ${oversized.length} oversized asset(s)` +
    ` (min-saving: ${MIN_SAVING}%, storage: ${storageConfig.provider})\n`,
  );

  const tempDir = await mkdtemp(path.join(tmpdir(), "showroom-optimize-"));
  const summary = { skipped: 0, optimized: 0, failed: 0, totalSaved: 0 };

  try {
    for (const asset of oversized) {
      const ext = path.extname(asset.key);
      const base = asset.key.slice(0, asset.key.length - ext.length);
      const backupKey = `${base}.original${ext}`;

      console.log(`\n▸ ${asset.kind}  ${asset.key}  (${toMb(asset.sizeBytes)} MB)`);

      const backupExists = await storageProvider.exists(backupKey);

      if (DRY_RUN) {
        console.log(`  backup : ${backupExists ? `already exists at ${backupKey}` : `would create ${backupKey}`}`);
        if (asset.kind === "HDR" && !FFMPEG_AVAILABLE) {
          console.log("  HDR    : ffmpeg not available — would skip");
        } else {
          console.log("  action : would optimize → estimate ~30–60% reduction");
        }
        continue;
      }

      const inputPath = path.join(tempDir, `input${ext}`);
      const outputPath = path.join(tempDir, `output${ext}`);

      try {
        // 1. Download
        process.stdout.write("  downloading… ");
        await downloadFile(asset.key, inputPath);
        console.log("done");

        // 2. Backup (skip if already backed up — never overwrite)
        if (!backupExists) {
          process.stdout.write(`  backing up as ${backupKey}… `);
          const contentType = asset.kind === "HDR" ? "image/vnd.radiance" : "model/gltf-binary";
          await uploadFile(backupKey, inputPath, contentType);
          console.log("done");
        } else {
          console.log(`  backup already exists at ${backupKey} — skipping`);
        }

        // 3. Optimize
        if (asset.kind === "MODEL") {
          process.stdout.write("  optimizing GLB… ");
          const metrics = await optimizeGlb(inputPath, outputPath);
          console.log("done");
          console.log(
            `  metrics : ${metrics.before.meshes} meshes/${metrics.before.primitives} prim/${metrics.before.triangles} tris/${metrics.before.textures} tex` +
            ` -> ${metrics.after.meshes} meshes/${metrics.after.primitives} prim/${metrics.after.triangles} tris/${metrics.after.textures} tex`,
          );
        } else if (asset.kind === "HDR") {
          if (!FFMPEG_AVAILABLE) {
            console.log("  HDR: ffmpeg not found — skipping (install ffmpeg to enable HDR optimization)");
            summary.skipped++;
            continue;
          }
          process.stdout.write("  optimizing HDR… ");
          const ok = optimizeHdr(inputPath, outputPath);
          if (!ok) { console.log("ffmpeg failed"); summary.failed++; continue; }
          console.log("done");
        } else {
          summary.skipped++;
          continue;
        }

        // 4. Compare sizes
        const { size: newSize } = await stat(outputPath);
        const pct = pctSaved(asset.sizeBytes, newSize);
        console.log(`  size   : ${toMb(asset.sizeBytes)} MB → ${toMb(newSize)} MB  (−${pct.toFixed(1)}%)`);

        if (pct < MIN_SAVING) {
          console.log(`  skipped: saving ${pct.toFixed(1)}% < min-saving ${MIN_SAVING}%`);
          summary.skipped++;
          continue;
        }

        // 5. Re-upload
        process.stdout.write("  uploading optimized file… ");
        const contentType = asset.kind === "HDR" ? "image/vnd.radiance" : "model/gltf-binary";
        await uploadFile(asset.key, outputPath, contentType);
        console.log("done");

        // 6. Update DB
        await prisma.asset.update({ where: { id: asset.id }, data: { sizeBytes: newSize } });

        summary.optimized++;
        summary.totalSaved += asset.sizeBytes - newSize;
      } catch (err) {
        console.error(`  ERROR: ${err.message}`);
        summary.failed++;
      } finally {
        await rm(inputPath, { force: true });
        await rm(outputPath, { force: true });
      }
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
    await prisma.$disconnect();
  }

  console.log(`
─────────────────────────────────────
Summary:
  Optimized  : ${summary.optimized}
  Skipped    : ${summary.skipped}
  Failed     : ${summary.failed}
  Total saved: ${toMb(summary.totalSaved)} MB
─────────────────────────────────────`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((err) => { console.error(err); process.exit(1); });
}
