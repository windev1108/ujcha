-- AlterTable
ALTER TABLE "GroupCollectionEntry" ADD COLUMN     "confirmedBy" TEXT;

-- AlterTable
ALTER TABLE "HostPayoutProfile" ADD COLUMN     "lastWebhookAt" TIMESTAMP(3),
ADD COLUMN     "webhookSecret" TEXT,
ADD COLUMN     "webhookToken" TEXT;

-- CreateTable
CREATE TABLE "GroupCollectionTransaction" (
    "id" UUID NOT NULL,
    "collectionId" UUID NOT NULL,
    "entryId" UUID,
    "hostUserId" UUID NOT NULL,
    "providerTxId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "content" TEXT NOT NULL,
    "transactionDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupCollectionTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GroupCollectionTransaction_collectionId_idx" ON "GroupCollectionTransaction"("collectionId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupCollectionTransaction_hostUserId_providerTxId_key" ON "GroupCollectionTransaction"("hostUserId", "providerTxId");

-- CreateIndex
CREATE UNIQUE INDEX "HostPayoutProfile_webhookToken_key" ON "HostPayoutProfile"("webhookToken");

-- AddForeignKey
ALTER TABLE "GroupCollectionTransaction" ADD CONSTRAINT "GroupCollectionTransaction_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "GroupCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

