/*
  Warnings:

  - You are about to drop the column `maxFreeValue` on the `FreeUpgradePromo` table. All the data in the column will be lost.
  - You are about to drop the column `type` on the `FreeUpgradePromo` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "FreeUpgradePromo" DROP COLUMN "maxFreeValue",
DROP COLUMN "type",
ADD COLUMN     "freeTopping" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "freeUpsize" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "maxToppingValue" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "maxUpsizeValue" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- DropEnum
DROP TYPE "FreeUpgradeType";
