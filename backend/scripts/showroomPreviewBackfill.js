#!/usr/bin/env node
import "dotenv/config";
import { pathToFileURL } from "node:url";
import prisma from "../src/lib/prisma.js";
import { stopPreviewBoss } from "../src/lib/previewQueue.js";
import { isShowroomPreviewEnabled } from "../src/lib/showroomPreviewService.js";
import { scheduleShowroomPreviewAfterPublish } from "../src/lib/showroomService.js";

const MAX_LIMIT = 200;
const SAMPLE_LIMIT = 20;

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const rows = await prisma.showroom.findMany({
    where: { status: "PUBLISHED", deletedAt: null },
    select: {
      id: true,
      thumbnailAssetId: true,
      publishedConfig: { select: { configSnapshot: true } },
      previewJobs: {
        where: { purpose: "CARD" },
        take: 1,
        select: { status: true, outputImageAssetId: true },
      },
    },
    orderBy: [{ publishedAt: "asc" }, { id: "asc" }],
    ...(args.cursor ? { cursor: { id: args.cursor }, skip: 1 } : {}),
    take: args.limit + 1,
  });
  const hasMore = rows.length > args.limit;
  const showrooms = hasMore ? rows.slice(0, args.limit) : rows;
  const report = classifyShowrooms(showrooms);
  const { candidates, ...reportSummary } = report;
  const nextCursor = hasMore ? showrooms.at(-1)?.id ?? null : null;
  if (args.dryRun) {
    process.stdout.write(`${JSON.stringify({
      dryRun: true,
      scanned: showrooms.length,
      nextCursor,
      ...reportSummary,
    }, null, 2)}\n`);
    return;
  }
  if (!args.confirm) throw new Error("Pass --execute --confirm to enqueue showroom previews");
  if (!args.hasExplicitLimit) throw new Error("Backfill execution requires an explicit --limit=<1-200>");
  if (!isShowroomPreviewEnabled()) throw new Error("SHOWROOM_PREVIEW_ENABLED=true is required to enqueue the backfill");
  let queued = 0;
  let unchanged = 0;
  for (const showroom of candidates) {
    const job = await scheduleShowroomPreviewAfterPublish(showroom.id, { username: "showroom-preview-backfill" });
    if (job?.status === "PENDING") queued += 1;
    else unchanged += 1;
  }
  process.stdout.write(`${JSON.stringify({
    dryRun: false,
    scanned: showrooms.length,
    nextCursor,
    eligible: reportSummary.eligible,
    queued,
    unchanged,
    skipped: reportSummary.skipped,
  }, null, 2)}\n`);
}

export function parseArgs(argv) {
  const limitToken = argv.find((token) => token.startsWith("--limit="));
  const cursorToken = argv.find((token) => token.startsWith("--cursor="));
  return {
    dryRun: !argv.includes("--execute"),
    confirm: argv.includes("--confirm"),
    limit: Math.max(1, Math.min(MAX_LIMIT, Number(limitToken?.slice("--limit=".length)) || 50)),
    hasExplicitLimit: Boolean(limitToken),
    cursor: cursorToken?.slice("--cursor=".length) || null,
  };
}

export function classifyShowrooms(showrooms) {
  const buckets = {
    manualThumbnail: [],
    gallery: [],
    readyGenerated: [],
    missingPublishedSnapshot: [],
    candidates: [],
  };
  for (const showroom of showrooms) {
    if (showroom.thumbnailAssetId) buckets.manualThumbnail.push(showroom);
    else if (hasGalleryImage(showroom.publishedConfig?.configSnapshot?.gallery)) buckets.gallery.push(showroom);
    else if (!showroom.publishedConfig?.configSnapshot) buckets.missingPublishedSnapshot.push(showroom);
    else if (hasReadyGeneratedPreview(showroom.previewJobs?.[0])) buckets.readyGenerated.push(showroom);
    else buckets.candidates.push(showroom);
  }
  return {
    eligible: buckets.candidates.length,
    skipped: {
      manualThumbnail: buckets.manualThumbnail.length,
      gallery: buckets.gallery.length,
      readyGenerated: buckets.readyGenerated.length,
      missingPublishedSnapshot: buckets.missingPublishedSnapshot.length,
    },
    candidateSample: buckets.candidates.slice(0, SAMPLE_LIMIT).map((showroom) => showroom.id),
    candidates: buckets.candidates,
  };
}

function hasGalleryImage(gallery) {
  return Array.isArray(gallery) && gallery.some((item) => (
    item?.assetId || item?.imageAssetId || item?.key || item?.url || item?.publicUrl || item?.thumbnailUrl
  ));
}

function hasReadyGeneratedPreview(job) {
  return job?.status === "READY" && Boolean(job.outputImageAssetId);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((error) => {
      console.error("showroomPreviewBackfill failed:", error?.message ?? "Unknown error");
      process.exitCode = 1;
    })
    .finally(async () => {
      await stopPreviewBoss();
      await prisma.$disconnect();
    });
}
