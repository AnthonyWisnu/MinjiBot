BEGIN;

-- AlterTable
ALTER TABLE "TenantGroup" ADD COLUMN     "excludedFromGlobal" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "treasuryBalance" SET DEFAULT 500000000;

-- AlterTable
ALTER TABLE "GroupMemberProfile" ALTER COLUMN "moneyBalance" SET DEFAULT 25000,
ALTER COLUMN "totalMoneyEarned" SET DEFAULT 25000;

-- CreateTable
CREATE TABLE "SeasonState" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "currentSeasonNumber" INTEGER NOT NULL DEFAULT 0,
    "seasonName" TEXT NOT NULL DEFAULT 'Pre-Season (Masa Percobaan)',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endsAt" TIMESTAMP(3),
    "durationDays" INTEGER NOT NULL DEFAULT 30,
    "autoResetEnabled" BOOLEAN NOT NULL DEFAULT true,
    "lastResetAt" TIMESTAMP(3),
    "lastResetBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeasonState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeasonArchive" (
    "id" TEXT NOT NULL,
    "seasonNumber" INTEGER NOT NULL,
    "seasonName" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "totalGroups" INTEGER NOT NULL,
    "totalPlayers" INTEGER NOT NULL,
    "summaryStats" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SeasonArchive_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeasonLeaderboardSnapshot" (
    "id" TEXT NOT NULL,
    "seasonNumber" INTEGER NOT NULL,
    "scope" TEXT NOT NULL,
    "groupJid" TEXT,
    "groupName" TEXT,
    "category" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "subjectId" TEXT NOT NULL,
    "displayLabel" TEXT NOT NULL,
    "score" BIGINT NOT NULL,
    "metadata" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SeasonLeaderboardSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SeasonArchive_seasonNumber_key" ON "SeasonArchive"("seasonNumber");

-- CreateIndex
CREATE INDEX "SeasonLeaderboardSnapshot_seasonNumber_scope_category_rank_idx" ON "SeasonLeaderboardSnapshot"("seasonNumber", "scope", "category", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "SeasonLeaderboardSnapshot_seasonNumber_scope_groupJid_categ_key" ON "SeasonLeaderboardSnapshot"("seasonNumber", "scope", "groupJid", "category", "rank");

CREATE UNIQUE INDEX "SeasonLeaderboardSnapshot_global_rank_key"
ON "SeasonLeaderboardSnapshot"("seasonNumber", "category", "rank")
WHERE "scope" = 'GLOBAL';

COMMIT;
