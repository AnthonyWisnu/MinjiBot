-- V3.5 Fairness, Global Synced Events, Season Taint Guard, & TopGlobal Privacy DisplayName
ALTER TABLE "TenantGroup" ADD COLUMN IF NOT EXISTS "taintedForSeasonNumber" INTEGER;
ALTER TABLE "GroupMemberProfile" ADD COLUMN IF NOT EXISTS "displayName" TEXT;
ALTER TABLE "SeasonState" ADD COLUMN IF NOT EXISTS "globalEventState" JSONB;
