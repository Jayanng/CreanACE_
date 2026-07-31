-- CreateTable
CREATE TABLE "LaunchMeta" (
    "requestId" TEXT NOT NULL,
    "flowType" TEXT NOT NULL,
    "chain" TEXT NOT NULL,
    "tokenName" TEXT NOT NULL,
    "tokenSymbol" TEXT NOT NULL,
    "adminAddress" TEXT NOT NULL,
    "rule" JSONB NOT NULL,
    "initialSupply" TEXT,
    "custodyURI" TEXT,
    "listPriceUsdc" TEXT,
    "listAmount" TEXT,
    "autoList" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LaunchMeta_pkey" PRIMARY KEY ("requestId")
);
