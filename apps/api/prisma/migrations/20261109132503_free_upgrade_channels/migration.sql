-- AlterTable
ALTER TABLE "FreeUpgradePromo" ADD COLUMN     "channels" TEXT[] DEFAULT ARRAY['delivery', 'pickup', 'table']::TEXT[];
