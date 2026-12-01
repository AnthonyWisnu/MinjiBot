-- Drop partial/nullable unique indexes and enforce non-null scopeKey on SeasonLeaderboardSnapshot
DROP INDEX IF EXISTS "SeasonLeaderboardSnapshot_global_rank_key";
DROP INDEX IF EXISTS "SeasonLeaderboardSnapshot_seasonNumber_scope_groupJid_categ_key";

ALTER TABLE "SeasonLeaderboardSnapshot" ADD COLUMN IF NOT EXISTS "scopeKey" TEXT;
UPDATE "SeasonLeaderboardSnapshot"
SET "scopeKey" = COALESCE("groupJid", 'GLOBAL')
WHERE "scopeKey" IS NULL;
ALTER TABLE "SeasonLeaderboardSnapshot" ALTER COLUMN "scopeKey" SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "SeasonLeaderboardSnapshot_seasonNumber_scope_scopeKey_category_rank_key"
ON "SeasonLeaderboardSnapshot"("seasonNumber", "scope", "scopeKey", "category", "rank");
