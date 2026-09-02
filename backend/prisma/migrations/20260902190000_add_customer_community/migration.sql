-- Customer Community V1 is additive and default-off at the application
-- layer. These tables hold only bounded text/rating content and closed
-- moderation/report reason vocabularies.
CREATE TYPE "CommunityContentStatus" AS ENUM ('PUBLISHED', 'HIDDEN', 'REMOVED', 'DELETED_BY_AUTHOR');
CREATE TYPE "CommunityModerationReason" AS ENUM ('SPAM', 'ABUSE', 'HATE', 'HARASSMENT', 'PRIVACY', 'ILLEGAL', 'OTHER');
CREATE TYPE "CommunityContentTargetType" AS ENUM ('PRODUCT_REVIEW', 'SHOWROOM_COMMENT');
CREATE TYPE "CommunityReportReason" AS ENUM ('SPAM', 'ABUSE', 'HATE', 'HARASSMENT', 'PRIVACY', 'ILLEGAL', 'OTHER');

CREATE TABLE "ProductReview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "rating" INTEGER,
    "body" TEXT NOT NULL,
    "status" "CommunityContentStatus" NOT NULL DEFAULT 'PUBLISHED',
    "moderationReason" "CommunityModerationReason",
    "moderatedAt" TIMESTAMP(3),
    "moderatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductReview_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ProductReview_rating_check" CHECK ((
      ("status" = 'DELETED_BY_AUTHOR' AND "rating" IS NULL)
      OR
      ("status" <> 'DELETED_BY_AUTHOR' AND "rating" >= 1 AND "rating" <= 5)
    ) IS TRUE)
);

CREATE TABLE "ShowroomComment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "showroomId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "CommunityContentStatus" NOT NULL DEFAULT 'PUBLISHED',
    "moderationReason" "CommunityModerationReason",
    "moderatedAt" TIMESTAMP(3),
    "moderatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShowroomComment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ContentReport" (
    "id" TEXT NOT NULL,
    "reporterUserId" TEXT NOT NULL,
    "targetType" "CommunityContentTargetType" NOT NULL,
    "targetId" TEXT NOT NULL,
    "reason" "CommunityReportReason" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentReport_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductReview_userId_productId_key" ON "ProductReview"("userId", "productId");
CREATE INDEX "ProductReview_productId_status_createdAt_id_idx" ON "ProductReview"("productId", "status", "createdAt", "id");
CREATE INDEX "ProductReview_userId_createdAt_id_idx" ON "ProductReview"("userId", "createdAt", "id");
CREATE INDEX "ProductReview_moderatedByUserId_moderatedAt_idx" ON "ProductReview"("moderatedByUserId", "moderatedAt");
CREATE INDEX "ShowroomComment_showroomId_status_createdAt_id_idx" ON "ShowroomComment"("showroomId", "status", "createdAt", "id");
CREATE INDEX "ShowroomComment_userId_createdAt_id_idx" ON "ShowroomComment"("userId", "createdAt", "id");
CREATE INDEX "ShowroomComment_moderatedByUserId_moderatedAt_idx" ON "ShowroomComment"("moderatedByUserId", "moderatedAt");
CREATE UNIQUE INDEX "ContentReport_reporterUserId_targetType_targetId_key" ON "ContentReport"("reporterUserId", "targetType", "targetId");
CREATE INDEX "ContentReport_targetType_targetId_createdAt_id_idx" ON "ContentReport"("targetType", "targetId", "createdAt", "id");
CREATE INDEX "ContentReport_reporterUserId_createdAt_id_idx" ON "ContentReport"("reporterUserId", "createdAt", "id");

ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_moderatedByUserId_fkey"
  FOREIGN KEY ("moderatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ShowroomComment" ADD CONSTRAINT "ShowroomComment_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ShowroomComment" ADD CONSTRAINT "ShowroomComment_showroomId_fkey"
  FOREIGN KEY ("showroomId") REFERENCES "Showroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShowroomComment" ADD CONSTRAINT "ShowroomComment_moderatedByUserId_fkey"
  FOREIGN KEY ("moderatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ContentReport" ADD CONSTRAINT "ContentReport_reporterUserId_fkey"
  FOREIGN KEY ("reporterUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
