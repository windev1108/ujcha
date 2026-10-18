-- AlterTable
ALTER TABLE "SmsLog" ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "failedAt" TIMESTAMP(3),
ADD COLUMN     "sentAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "SmsLog_textbeeId_idx" ON "SmsLog"("textbeeId");
