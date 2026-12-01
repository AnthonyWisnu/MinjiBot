import { Prisma } from "@prisma/client";

interface RawTransaction {
  $queryRaw(query: Prisma.Sql): Promise<unknown>;
}

function supportsRawQueries(tx: object): tx is RawTransaction {
  return "$queryRaw" in tx && typeof tx.$queryRaw === "function";
}

export async function lockMemberRows(
  tx: object,
  groupJid: string,
  userJids: readonly string[],
): Promise<void> {
  if (!supportsRawQueries(tx) || userJids.length === 0) return;

  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "GroupMemberProfile"
    WHERE "groupJid" = ${groupJid} AND "userJid" IN (${Prisma.join(userJids)})
    ORDER BY "userJid" COLLATE "C"
    FOR UPDATE
  `);
}

export async function lockTenantRow(tx: object, groupJid: string): Promise<void> {
  if (!supportsRawQueries(tx)) return;
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "TenantGroup" WHERE "groupJid" = ${groupJid} FOR UPDATE
  `);
}

export async function lockClanRows(tx: object, ids: readonly string[]): Promise<void> {
  if (!supportsRawQueries(tx) || ids.length === 0) return;
  await tx.$queryRaw(Prisma.sql`
    SELECT "id" FROM "GroupClan" WHERE "id" IN (${Prisma.join(ids)})
    ORDER BY "id" COLLATE "C" FOR UPDATE
  `);
}

export async function lockTenantOperation(
  tx: object,
  groupJid: string,
  operation:
    | "lottery"
    | "redeem"
    | "auction"
    | "drops"
    | "worldBoss"
    | "topWealthTax"
    | "bounties"
    | "politics",
): Promise<boolean> {
  if (!supportsRawQueries(tx)) return false;
  await tx.$queryRaw(Prisma.sql`
    SELECT 1 AS "locked" FROM pg_advisory_xact_lock(hashtext(${operation}), hashtext(${groupJid}))
  `);
  return true;
}
