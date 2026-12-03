-- Add GlobalRedeemCode for Super Owner cross-group / targeted event redeem codes
CREATE TABLE IF NOT EXISTS "GlobalRedeemCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'ALL',
    "targetGroupJid" TEXT,
    "targetTenantCode" TEXT,
    "rewardLimit" INTEGER NOT NULL DEFAULT 0,
    "rewardMoney" BIGINT NOT NULL DEFAULT 0,
    "rewardPoints" INTEGER NOT NULL DEFAULT 0,
    "rewardXp" INTEGER NOT NULL DEFAULT 0,
    "rewardCrates" JSONB NOT NULL DEFAULT '{}',
    "rewardItems" JSONB NOT NULL DEFAULT '{}',
    "isMystery" BOOLEAN NOT NULL DEFAULT false,
    "minLevel" INTEGER NOT NULL DEFAULT 3,
    "maxClaims" INTEGER NOT NULL DEFAULT 100,
    "claimedByJids" JSONB NOT NULL DEFAULT '[]',
    "claimedCount" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GlobalRedeemCode_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "GlobalRedeemCode_code_key" ON "GlobalRedeemCode"("code");
CREATE INDEX IF NOT EXISTS "GlobalRedeemCode_isActive_expiresAt_idx" ON "GlobalRedeemCode"("isActive", "expiresAt");
CREATE INDEX IF NOT EXISTS "GlobalRedeemCode_targetGroupJid_idx" ON "GlobalRedeemCode"("targetGroupJid");
