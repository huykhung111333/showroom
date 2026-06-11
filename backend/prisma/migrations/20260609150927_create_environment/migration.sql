-- CreateTable
CREATE TABLE "Environment" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hdrUrl" TEXT NOT NULL,
    "ambientIntensity" DOUBLE PRECISION NOT NULL,
    "directionalIntensity" DOUBLE PRECISION NOT NULL,
    "directionalPosition" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Environment_pkey" PRIMARY KEY ("id")
);
