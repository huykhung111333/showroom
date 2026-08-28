import { PgBoss } from "pg-boss";
import {
  PREVIEW_QUEUE_BACKFILL,
  PREVIEW_QUEUE_INTERACTIVE,
} from "./assetPreviewService.js";
import {
  SHOWROOM_PREVIEW_QUEUE_BACKFILL,
  SHOWROOM_PREVIEW_QUEUE_INTERACTIVE,
} from "./showroomPreviewService.js";

const SCHEMA = "pgboss";
let bossPromise = null;

export async function getPreviewBoss() {
  if (!bossPromise) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not configured");
    const boss = new PgBoss({
      connectionString,
      schema: SCHEMA,
      // Deployment runs `preview:queue:migrate`; a production process must
      // fail closed on an absent/drifted schema rather than mutate it at boot.
      migrate: false,
      createSchema: false,
      useListenNotify: true,
      supervise: true,
      application_name: "showroom-preview-v2",
    });
    boss.on("error", (error) => console.error("preview pg-boss error", error));
    bossPromise = boss.start().then(async () => {
      if (!await boss.isInstalled()) throw new Error("pg-boss schema is not installed; run preview:queue:migrate");
      return boss;
    });
  }
  return bossPromise;
}

export async function enqueuePreviewExecution({ jobId, sourceAssetId, generation, sourceFingerprint, renderFingerprint, queueMode }) {
  const boss = await getPreviewBoss();
  const queue = queueMode === "BACKFILL" ? PREVIEW_QUEUE_BACKFILL : PREVIEW_QUEUE_INTERACTIVE;
  return boss.upsert(queue, {
    jobId,
    sourceAssetId,
    generation,
    sourceFingerprint,
    renderFingerprint,
  }, {
    singletonKey: sourceAssetId,
    priority: queueMode === "BACKFILL" ? 1 : 10,
    retryLimit: 2,
    retryDelay: 15,
    retryBackoff: true,
    retryDelayMax: 120,
    heartbeatSeconds: 30,
    expireInSeconds: 110,
    deleteAfterSeconds: 7 * 24 * 60 * 60,
  });
}

export async function enqueueShowroomPreviewExecution({ jobId, showroomId, generation, sourceFingerprint, queueMode }) {
  const boss = await getPreviewBoss();
  const queue = queueMode === "BACKFILL" ? SHOWROOM_PREVIEW_QUEUE_BACKFILL : SHOWROOM_PREVIEW_QUEUE_INTERACTIVE;
  return boss.upsert(queue, {
    jobId,
    showroomId,
    generation,
    sourceFingerprint,
  }, {
    singletonKey: showroomId,
    priority: queueMode === "BACKFILL" ? 1 : 10,
    retryLimit: 2,
    retryDelay: 20,
    retryBackoff: true,
    retryDelayMax: 180,
    heartbeatSeconds: 45,
    expireInSeconds: 180,
    deleteAfterSeconds: 7 * 24 * 60 * 60,
  });
}

export async function setupPreviewQueues() {
  const boss = await getPreviewBoss();
  await createPreviewQueuePair(boss, PREVIEW_QUEUE_INTERACTIVE, PREVIEW_QUEUE_BACKFILL, {
    retryDelay: 15,
    expireInSeconds: 110,
  });
  await createPreviewQueuePair(boss, SHOWROOM_PREVIEW_QUEUE_INTERACTIVE, SHOWROOM_PREVIEW_QUEUE_BACKFILL, {
    retryDelay: 20,
    expireInSeconds: 180,
  });
}

async function createPreviewQueuePair(boss, interactive, backfill, { retryDelay, expireInSeconds }) {
  await boss.createQueue(`${interactive}-dlq`, { notify: true });
  await boss.createQueue(`${backfill}-dlq`, { notify: true });
  await boss.createQueue(interactive, {
    policy: "stately",
    notify: true,
    deadLetter: `${interactive}-dlq`,
    retryLimit: 2,
    retryDelay,
    retryBackoff: true,
    retryDelayMax: 120,
    heartbeatSeconds: 30,
    expireInSeconds,
  });
  await boss.createQueue(backfill, {
    policy: "stately",
    notify: true,
    deadLetter: `${backfill}-dlq`,
    retryLimit: 2,
    retryDelay,
    retryBackoff: true,
    retryDelayMax: 120,
    heartbeatSeconds: 30,
    expireInSeconds,
  });
}

export async function stopPreviewBoss() {
  if (!bossPromise) return;
  const boss = await bossPromise;
  await boss.stop();
  bossPromise = null;
}
