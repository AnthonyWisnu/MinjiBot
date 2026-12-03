import { Prisma, type GlobalRedeemCode } from "@prisma/client";

import { parseClaimedJids } from "./groupRedeemCode.repository";
import { prisma, type PrismaTransactionClient } from "./prismaClient";

type Client = typeof prisma | PrismaTransactionClient;

export interface CreateGlobalRedeemRecordInput {
  code: string;
  scope: string;
  targetGroupJid: string | null;
  targetTenantCode: string | null;
  rewardLimit: number;
  rewardMoney: bigint;
  rewardPoints: number;
  rewardXp: number;
  rewardCrates: Record<string, number>;
  rewardItems: Record<string, number>;
  isMystery: boolean;
  minLevel: number;
  maxClaims: number;
  createdBy: string;
  expiresAt: Date | null;
  createdAt?: Date;
}

/** Repository transaksi database untuk kode redeem global / event Super Owner. */
export class GlobalRedeemCodeRepository {
  constructor(private readonly client: Client = prisma) {}

  async lockByCode(tx: PrismaTransactionClient, code: string): Promise<void> {
    if (!("$queryRaw" in tx) || typeof tx.$queryRaw !== "function") {
      return;
    }
    const normalized = code.trim().toUpperCase();
    await tx.$queryRaw(Prisma.sql`
      SELECT 1 AS "locked" FROM pg_advisory_xact_lock(hashtext('global_redeem'), hashtext(${normalized}))
    `);
    await tx.$queryRaw(Prisma.sql`
      SELECT "id" FROM "GlobalRedeemCode" WHERE "code" = ${normalized} FOR UPDATE
    `);
  }

  findByCode(code: string, tx?: PrismaTransactionClient): Promise<GlobalRedeemCode | null> {
    const db = tx ?? this.client;
    return db.globalRedeemCode.findUnique({
      where: { code: code.trim().toUpperCase() },
    });
  }

  listRecent(limit = 20): Promise<GlobalRedeemCode[]> {
    return this.client.globalRedeemCode.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  }

  listActiveForGroup(
    groupJid: string,
    excludedFromGlobal: boolean,
    now = new Date(),
    limit = 10,
  ): Promise<GlobalRedeemCode[]> {
    const allowedScopes: Prisma.GlobalRedeemCodeWhereInput[] = [
      { scope: "ALL" },
      { scope: "GROUP", targetGroupJid: groupJid },
    ];
    if (excludedFromGlobal) {
      allowedScopes.push({ scope: "NON_GLOBAL" });
    }

    return this.client.globalRedeemCode.findMany({
      where: {
        isActive: true,
        AND: [
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          { OR: allowedScopes },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  }

  create(input: CreateGlobalRedeemRecordInput, tx?: PrismaTransactionClient): Promise<GlobalRedeemCode> {
    const db = tx ?? this.client;
    return db.globalRedeemCode.create({
      data: {
        code: input.code.trim().toUpperCase(),
        scope: input.scope,
        targetGroupJid: input.targetGroupJid,
        targetTenantCode: input.targetTenantCode,
        rewardLimit: input.rewardLimit,
        rewardMoney: input.rewardMoney,
        rewardPoints: input.rewardPoints,
        rewardXp: input.rewardXp,
        rewardCrates: input.rewardCrates,
        rewardItems: input.rewardItems,
        isMystery: input.isMystery,
        minLevel: input.minLevel,
        maxClaims: input.maxClaims,
        claimedByJids: [],
        claimedCount: 0,
        isActive: true,
        createdBy: input.createdBy,
        expiresAt: input.expiresAt,
        createdAt: input.createdAt,
      },
    });
  }

  recordClaim(
    id: string,
    claimedByJids: string[],
    tx?: PrismaTransactionClient,
  ): Promise<GlobalRedeemCode> {
    const db = tx ?? this.client;
    return db.globalRedeemCode.update({
      where: { id },
      data: {
        claimedByJids,
        claimedCount: { increment: 1 },
      },
    });
  }

  async deactivateByCode(code: string): Promise<GlobalRedeemCode | null> {
    const existing = await this.findByCode(code);
    if (!existing) return null;
    return this.client.globalRedeemCode.update({
      where: { id: existing.id },
      data: { isActive: false },
    });
  }

  updateById(
    id: string,
    data: Prisma.GlobalRedeemCodeUpdateInput,
    tx?: PrismaTransactionClient,
  ): Promise<GlobalRedeemCode> {
    const db = tx ?? this.client;
    return db.globalRedeemCode.update({
      where: { id },
      data,
    });
  }
}

export { parseClaimedJids };
export const globalRedeemCodeRepository = new GlobalRedeemCodeRepository();
