CREATE TABLE "PreviewWorkerHeartbeat" (
  "workerKind" TEXT NOT NULL,
  "instanceId" TEXT NOT NULL,
  "rendererVersion" TEXT NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PreviewWorkerHeartbeat_pkey" PRIMARY KEY ("workerKind")
);
