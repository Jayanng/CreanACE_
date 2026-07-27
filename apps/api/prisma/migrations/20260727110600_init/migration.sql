-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "customerId" TEXT,
    "cvRecordId" TEXT,
    "chain" TEXT NOT NULL,
    "tier" INTEGER NOT NULL,
    "subTier" INTEGER NOT NULL,
    "group" TEXT NOT NULL,
    "subGroup" TEXT NOT NULL,
    "countries" TEXT NOT NULL,
    "status" INTEGER NOT NULL,
    "expirationTime" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ATokenApply" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "flowType" TEXT NOT NULL,
    "applyStatus" TEXT NOT NULL,
    "chain" TEXT NOT NULL,
    "atokenAddress" TEXT,
    "originTokenAddress" TEXT,
    "tokenSymbol" TEXT,
    "txHash" TEXT,
    "callbackStatus" TEXT,
    "callbackAttempts" INTEGER,
    "callbackLastError" TEXT,
    "issuedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ATokenApply_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transfer" (
    "id" TEXT NOT NULL,
    "txHash" TEXT NOT NULL,
    "chain" TEXT NOT NULL,
    "tokenAddr" TEXT NOT NULL,
    "fromAddr" TEXT NOT NULL,
    "toAddr" TEXT NOT NULL,
    "amount" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL,
    "reason" TEXT,
    "travelRuleUrl" TEXT,
    "blockNumber" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Offer" (
    "id" TEXT NOT NULL,
    "offerId" INTEGER NOT NULL,
    "tokenAddr" TEXT NOT NULL,
    "seller" TEXT NOT NULL,
    "amount" TEXT NOT NULL,
    "pricePerUnit" TEXT NOT NULL,
    "quote" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL,

    CONSTRAINT "Offer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "blockNumber" INTEGER NOT NULL,
    "txHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RampOrder" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "buyOrSell" TEXT NOT NULL,
    "wallet" TEXT NOT NULL,
    "chain" TEXT NOT NULL,
    "quoteToken" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RampOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndexerState" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "lastProcessedBlock" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "IndexerState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_wallet_key" ON "User"("wallet");

-- CreateIndex
CREATE UNIQUE INDEX "ATokenApply_requestId_key" ON "ATokenApply"("requestId");

-- CreateIndex
CREATE UNIQUE INDEX "Offer_offerId_key" ON "Offer"("offerId");

-- CreateIndex
CREATE UNIQUE INDEX "RampOrder_orderId_key" ON "RampOrder"("orderId");
