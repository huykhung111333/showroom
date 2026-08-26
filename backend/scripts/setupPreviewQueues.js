#!/usr/bin/env node
import "dotenv/config";
import { setupPreviewQueues, stopPreviewBoss } from "../src/lib/previewQueue.js";

try {
  await setupPreviewQueues();
  console.log("Preview V2 pg-boss queues are configured.");
} finally {
  await stopPreviewBoss();
}
