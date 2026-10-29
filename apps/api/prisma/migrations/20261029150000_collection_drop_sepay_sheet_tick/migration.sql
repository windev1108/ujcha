-- Bỏ tự đối soát SePay của chủ nhóm (quay về xác nhận tay)
DROP TABLE "GroupCollectionTransaction";

-- DropIndex
DROP INDEX "HostPayoutProfile_webhookToken_key";

-- AlterTable
ALTER TABLE "HostPayoutProfile" DROP COLUMN "lastWebhookAt",
DROP COLUMN "webhookSecret",
DROP COLUMN "webhookToken";

-- Ghi nhớ giá trị ô "Đã chuyển" đã ghi lên Google Sheet
ALTER TABLE "GroupCollectionEntry" DROP COLUMN "confirmedBy",
ADD COLUMN     "sheetTick" BOOLEAN;
