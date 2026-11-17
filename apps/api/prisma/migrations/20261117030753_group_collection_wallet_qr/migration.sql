/*
  Warnings:

  - You are about to drop the column `sheetDeletedAt` on the `GroupCollection` table. All the data in the column will be lost.
  - You are about to drop the column `sheetId` on the `GroupCollection` table. All the data in the column will be lost.
  - You are about to drop the column `sheetQrMode` on the `GroupCollection` table. All the data in the column will be lost.
  - You are about to drop the column `sheetUrl` on the `GroupCollection` table. All the data in the column will be lost.
  - You are about to drop the column `sheetWithQr` on the `GroupCollection` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "GroupCollection" DROP COLUMN "sheetDeletedAt",
DROP COLUMN "sheetId",
DROP COLUMN "sheetQrMode",
DROP COLUMN "sheetUrl",
DROP COLUMN "sheetWithQr",
ADD COLUMN     "walletQr" TEXT;

-- AlterTable
ALTER TABLE "HostPayoutProfile" ADD COLUMN     "walletQr" TEXT;
