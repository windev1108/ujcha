-- AlterTable
ALTER TABLE "PointCampaign" ADD COLUMN     "dailyEnd" TEXT,
ADD COLUMN     "dailyStart" TEXT,
ADD COLUMN     "recurrence" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ALTER COLUMN "endAt" DROP NOT NULL;

