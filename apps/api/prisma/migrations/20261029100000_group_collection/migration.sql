-- CreateEnum
CREATE TYPE "GroupCollectionEntryStatus" AS ENUM ('pending', 'claimed', 'paid');

-- CreateTable
CREATE TABLE "HostPayoutProfile" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "bankCode" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HostPayoutProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupCollection" (
    "id" UUID NOT NULL,
    "groupOrderId" UUID NOT NULL,
    "hostUserId" UUID NOT NULL,
    "bankCode" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GroupCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GroupCollectionEntry" (
    "id" UUID NOT NULL,
    "collectionId" UUID NOT NULL,
    "participantId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "code" TEXT NOT NULL,
    "status" "GroupCollectionEntryStatus" NOT NULL DEFAULT 'pending',
    "paidAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "claimedAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GroupCollectionEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HostPayoutProfile_userId_key" ON "HostPayoutProfile"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupCollection_groupOrderId_key" ON "GroupCollection"("groupOrderId");

-- CreateIndex
CREATE INDEX "GroupCollection_hostUserId_idx" ON "GroupCollection"("hostUserId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupCollectionEntry_participantId_key" ON "GroupCollectionEntry"("participantId");

-- CreateIndex
CREATE UNIQUE INDEX "GroupCollectionEntry_code_key" ON "GroupCollectionEntry"("code");

-- CreateIndex
CREATE INDEX "GroupCollectionEntry_collectionId_idx" ON "GroupCollectionEntry"("collectionId");

-- AddForeignKey
ALTER TABLE "HostPayoutProfile" ADD CONSTRAINT "HostPayoutProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupCollection" ADD CONSTRAINT "GroupCollection_groupOrderId_fkey" FOREIGN KEY ("groupOrderId") REFERENCES "GroupOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupCollectionEntry" ADD CONSTRAINT "GroupCollectionEntry_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "GroupCollection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupCollectionEntry" ADD CONSTRAINT "GroupCollectionEntry_participantId_fkey" FOREIGN KEY ("participantId") REFERENCES "GroupOrderParticipant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

