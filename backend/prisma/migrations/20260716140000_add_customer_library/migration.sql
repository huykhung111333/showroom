CREATE TABLE "ProductFavorite" (
  "userId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductFavorite_pkey" PRIMARY KEY ("userId", "productId")
);

CREATE TABLE "ShowroomFavorite" (
  "userId" TEXT NOT NULL,
  "showroomId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ShowroomFavorite_pkey" PRIMARY KEY ("userId", "showroomId")
);

CREATE TABLE "ProductViewHistory" (
  "userId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "lastViewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "viewCount" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "ProductViewHistory_pkey" PRIMARY KEY ("userId", "productId")
);

CREATE TABLE "ShowroomViewHistory" (
  "userId" TEXT NOT NULL,
  "showroomId" TEXT NOT NULL,
  "lastViewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "viewCount" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "ShowroomViewHistory_pkey" PRIMARY KEY ("userId", "showroomId")
);

CREATE INDEX "ProductFavorite_userId_createdAt_idx" ON "ProductFavorite"("userId", "createdAt");
CREATE INDEX "ShowroomFavorite_userId_createdAt_idx" ON "ShowroomFavorite"("userId", "createdAt");
CREATE INDEX "ProductViewHistory_userId_lastViewedAt_idx" ON "ProductViewHistory"("userId", "lastViewedAt");
CREATE INDEX "ShowroomViewHistory_userId_lastViewedAt_idx" ON "ShowroomViewHistory"("userId", "lastViewedAt");

ALTER TABLE "ProductFavorite" ADD CONSTRAINT "ProductFavorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductFavorite" ADD CONSTRAINT "ProductFavorite_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShowroomFavorite" ADD CONSTRAINT "ShowroomFavorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShowroomFavorite" ADD CONSTRAINT "ShowroomFavorite_showroomId_fkey" FOREIGN KEY ("showroomId") REFERENCES "Showroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductViewHistory" ADD CONSTRAINT "ProductViewHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductViewHistory" ADD CONSTRAINT "ProductViewHistory_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShowroomViewHistory" ADD CONSTRAINT "ShowroomViewHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ShowroomViewHistory" ADD CONSTRAINT "ShowroomViewHistory_showroomId_fkey" FOREIGN KEY ("showroomId") REFERENCES "Showroom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
