-- AlterTable
ALTER TABLE "GroupCollection" ADD COLUMN     "sheetId" TEXT,
ADD COLUMN     "sheetUrl" TEXT,
ADD COLUMN     "sheetWithQr" BOOLEAN NOT NULL DEFAULT false;

