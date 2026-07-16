#!/usr/bin/env node
import "dotenv/config";

import prisma from "../src/lib/prisma.js";
import { profileMediaStorage } from "../src/lib/profileMediaStorage.js";
import { processProfileMediaCleanupBatch, queueExpiredAvatarUploads } from "../src/lib/avatarService.js";

try {
  const queued = await queueExpiredAvatarUploads({ client: prisma });
  const result = await processProfileMediaCleanupBatch({ client: prisma, storage: profileMediaStorage });
  process.stdout.write(`${JSON.stringify({ queued, ...result })}\n`);
  if (result.pending > 0) process.exitCode = 2;
} catch {
  process.stderr.write("Profile avatar cleanup failed; inspect redacted application logs.\n");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
