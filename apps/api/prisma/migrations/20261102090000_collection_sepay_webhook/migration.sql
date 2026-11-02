-- Tự xác nhận bằng webhook SePay của chủ nhóm (tuỳ chọn, cấu hình 1 lần cho mọi đơn nhóm)
ALTER TABLE "HostPayoutProfile" ADD COLUMN     "webhookToken" TEXT,
ADD COLUMN     "webhookSecret" TEXT,
ADD COLUMN     "lastWebhookAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "HostPayoutProfile_webhookToken_key" ON "HostPayoutProfile"("webhookToken");

ALTER TABLE "GroupCollectionEntry" ADD COLUMN     "confirmedBy" TEXT;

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

CREATE INDEX "GroupCollectionTransaction_collectionId_idx" ON "GroupCollectionTransaction"("collectionId");

CREATE UNIQUE INDEX "GroupCollectionTransaction_hostUserId_providerTxId_key" ON "GroupCollectionTransaction"("hostUserId", "providerTxId");

ALTER TABLE "GroupCollectionTransaction" ADD CONSTRAINT "GroupCollectionTransaction_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "GroupCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
