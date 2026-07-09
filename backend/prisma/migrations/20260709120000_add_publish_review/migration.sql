-- CreateEnum
CREATE TYPE "PublishReviewTargetType" AS ENUM ('PRODUCT', 'SHOWROOM');

-- CreateEnum
CREATE TYPE "PublishReviewStatus" AS ENUM ('SUBMITTED', 'REJECTED', 'CANCELED', 'STALE', 'PUBLISHED');

-- CreateTable
CREATE TABLE "PublishReview" (
    "id" TEXT NOT NULL,
    "targetType" "PublishReviewTargetType" NOT NULL,
    "targetId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "submittedByUserId" TEXT NOT NULL,
    "reviewedByUserId" TEXT,
    "status" "PublishReviewStatus" NOT NULL,
    "draftHash" TEXT NOT NULL,
    "draftVersion" TEXT,
    "checklistSnapshot" JSONB NOT NULL,
    "submitComment" TEXT,
    "reviewComment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "reviewedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "PublishReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PublishReview_targetType_targetId_status_idx" ON "PublishReview"("targetType", "targetId", "status");

-- CreateIndex
CREATE INDEX "PublishReview_organizationId_status_createdAt_idx" ON "PublishReview"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "PublishReview_submittedByUserId_createdAt_idx" ON "PublishReview"("submittedByUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "PublishReview" ADD CONSTRAINT "PublishReview_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishReview" ADD CONSTRAINT "PublishReview_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PublishReview" ADD CONSTRAINT "PublishReview_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
