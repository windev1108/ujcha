-- CreateEnum
CREATE TYPE "GroupHostRewardStatus" AS ENUM ('issued', 'redeemed', 'revoked', 'expired');

-- AlterTable
ALTER TABLE "GroupOrder" ADD COLUMN     "groupDiscountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "pricingSnapshot" JSONB,
ADD COLUMN     "promoConfigSnapshot" JSONB;

-- AlterTable
ALTER TABLE "GroupOrderParticipant" ADD COLUMN     "contributionAmount" DECIMAL(12,2),
ADD COLUMN     "groupDiscountShare" DECIMAL(12,2),
ADD COLUMN     "itemsSubtotal" DECIMAL(12,2),
ADD COLUMN     "shippingShare" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "GroupOrderConfig" ADD COLUMN     "hostRewardJson" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "policyJson" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "GroupHostReward" (
    "id" UUID NOT NULL,
    "groupOrderId" UUID NOT NULL,
    "sourceOrderId" UUID,
    "userId" UUID NOT NULL,
    "status" "GroupHostRewardStatus" NOT NULL DEFAULT 'issued',
    "code" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "maxRetailPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "eligibleProductIds" JSONB NOT NULL DEFAULT '[]',
    "eligibleCategoryIds" JSONB NOT NULL DEFAULT '[]',
    "expiresAt" TIMESTAMP(3),
    "redeemedOrderId" UUID,
    "redeemedProductId" UUID,
    "redeemedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "revokeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GroupHostReward_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GroupHostReward_groupOrderId_key" ON "GroupHostReward"("groupOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupHostReward_sourceOrderId_key" ON "GroupHostReward"("sourceOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupHostReward_code_key" ON "GroupHostReward"("code");

-- CreateIndex
CREATE UNIQUE INDEX "GroupHostReward_redeemedOrderId_key" ON "GroupHostReward"("redeemedOrderId");

-- CreateIndex
CREATE INDEX "GroupHostReward_userId_status_idx" ON "GroupHostReward"("userId", "status");

-- CreateIndex
CREATE INDEX "GroupHostReward_status_idx" ON "GroupHostReward"("status");

-- AddForeignKey
ALTER TABLE "GroupHostReward" ADD CONSTRAINT "GroupHostReward_groupOrderId_fkey" FOREIGN KEY ("groupOrderId") REFERENCES "GroupOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupHostReward" ADD CONSTRAINT "GroupHostReward_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

