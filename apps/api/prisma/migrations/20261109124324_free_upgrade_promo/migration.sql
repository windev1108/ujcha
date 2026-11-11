-- CreateEnum
CREATE TYPE "FreeUpgradeType" AS ENUM ('upsize', 'topping');

-- CreateTable
CREATE TABLE "FreeUpgradePromo" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "FreeUpgradeType" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "maxDrinkPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "maxFreeValue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "maxCupsPerOrder" INTEGER NOT NULL DEFAULT 1,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FreeUpgradePromo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FreeUpgradePromo_isActive_idx" ON "FreeUpgradePromo"("isActive");

-- CreateIndex
CREATE INDEX "FreeUpgradePromo_startsAt_endsAt_idx" ON "FreeUpgradePromo"("startsAt", "endsAt");
