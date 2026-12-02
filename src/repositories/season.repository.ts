import { Prisma, TenantStatus } from "@prisma/client";

import { INITIAL_LIMIT_BALANCE } from "./groupMemberProfile.repository";
import { prisma, type PrismaTransactionClient } from "./prismaClient";

const GLOBAL_SEASON_ID = "global";
const SNAPSHOT_BATCH_SIZE = 500;
const UPDATE_CHUNK_SIZE = 20;

export class SeasonRepository {
  constructor(private readonly db = prisma) {}

  async getOrCreateState(now: Date, client: PrismaTransactionClient = this.db) {
    const where = { id: GLOBAL_SEASON_ID };
    const existing = await client.seasonState.findUnique({ where });
    if (existing) return existing;
    try {
      return await client.seasonState.upsert({
        where,
        create: { id: GLOBAL_SEASON_ID, startedAt: now },
        update: { id: GLOBAL_SEASON_ID },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return client.seasonState.findUniqueOrThrow({ where });
      }
      throw error;
    }
  }

  async lockStateRow(tx: PrismaTransactionClient): Promise<void> {
    const rawTx = tx as { $executeRaw?: unknown };
    if (typeof rawTx.$executeRaw === "function") {
      await (tx as typeof prisma).$executeRaw`
        SELECT "id" FROM "SeasonState" WHERE "id" = ${GLOBAL_SEASON_ID} FOR UPDATE
      `;
    }
  }

  updateState(data: Prisma.SeasonStateUpdateInput, tx: PrismaTransactionClient) {
    return tx.seasonState.update({ where: { id: GLOBAL_SEASON_ID }, data });
  }

  async transaction<T>(work: (tx: PrismaTransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.db.$transaction(work, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 60_000,
        });
      } catch (error) {
        if (
          attempt >= 3 ||
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== "P2034"
        )
          throw error;
      }
    }
  }

  async getLeaderboardCandidates(
    now: Date,
    client: PrismaTransactionClient = this.db,
    options: { includeExcludedGroups?: boolean } = {},
  ) {
    const tenantGroup: Prisma.TenantGroupWhereInput = {
      status: TenantStatus.ACTIVE,
      isBlocked: false,
      ...(options.includeExcludedGroups ? {} : { excludedFromGlobal: false }),
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    };
    const groupFields = { select: { name: true, excludedFromGlobal: true } } as const;
    const groups = await client.tenantGroup.count({
      where: { ...tenantGroup, excludedFromGlobal: false },
    });
    const profiles = await client.groupMemberProfile.findMany({
      where: { tenantGroup, OR: [{ level: { gt: 1 } }, { experience: { gt: 0 } }] },
      include: { tenantGroup: groupFields },
    });
    const clans = await client.groupClan.findMany({
      where: { tenantGroup },
      include: { tenantGroup: groupFields },
    });
    return { groups, profiles, clans };
  }

  async createArchive(
    archive: Prisma.SeasonArchiveCreateInput,
    snapshots: Prisma.SeasonLeaderboardSnapshotCreateManyInput[],
    tx: PrismaTransactionClient,
  ) {
    await tx.seasonArchive.create({ data: archive });
    for (let offset = 0; offset < snapshots.length; offset += SNAPSHOT_BATCH_SIZE) {
      await tx.seasonLeaderboardSnapshot.createMany({
        data: snapshots.slice(offset, offset + SNAPSHOT_BATCH_SIZE),
      });
    }
  }

  listArchives() {
    return this.db.seasonArchive.findMany({ orderBy: { seasonNumber: "desc" } });
  }

  findArchive(seasonNumber: number) {
    return this.db.seasonArchive.findUnique({ where: { seasonNumber } });
  }

  listSnapshots(seasonNumber: number, filters: { scope?: string; category?: string } = {}) {
    return this.db.seasonLeaderboardSnapshot.findMany({
      where: { seasonNumber, ...filters },
      orderBy: [{ scope: "asc" }, { scopeKey: "asc" }, { category: "asc" }, { rank: "asc" }],
    });
  }

  listProfileStates(tx: PrismaTransactionClient) {
    return tx.groupMemberProfile.findMany({
      select: { id: true, rpgState: true, limitBalance: true, reservedLimit: true },
    });
  }

  async refundReservedLimits(
    profiles: readonly { id: string; limitBalance: number; reservedLimit: number }[],
    tx: PrismaTransactionClient,
  ): Promise<void> {
    const rawTx = tx as { $executeRaw?: unknown };
    if (typeof rawTx.$executeRaw === "function") {
      await (tx as typeof prisma).$executeRaw`
        UPDATE "GroupMemberProfile"
        SET "limitBalance" = "limitBalance" + "reservedLimit", "reservedLimit" = 0
        WHERE "reservedLimit" > 0
      `;
      return;
    }
    const pending = profiles.filter((profile) => profile.reservedLimit > 0);
    for (let offset = 0; offset < pending.length; offset += UPDATE_CHUNK_SIZE) {
      await Promise.all(
        pending.slice(offset, offset + UPDATE_CHUNK_SIZE).map((profile) =>
          tx.groupMemberProfile.update({
            where: { id: profile.id },
            data: { limitBalance: profile.limitBalance + profile.reservedLimit, reservedLimit: 0 },
            select: { id: true },
          }),
        ),
      );
    }
  }

  resetProfileBalances(
    money: bigint,
    tx: PrismaTransactionClient,
    options?: { fullBetaWipe?: boolean; defaultLimitBalance?: number },
  ) {
    const betaResetData = options?.fullBetaWipe
      ? {
          limitBalance: options.defaultLimitBalance ?? INITIAL_LIMIT_BALANCE,
          totalLimitsEarned: options.defaultLimitBalance ?? INITIAL_LIMIT_BALANCE,
          partnerJid: null,
          partnerSince: null,
          messageCount: 0,
        }
      : {};
    return tx.groupMemberProfile.updateMany({
      data: {
        moneyBalance: money,
        bankBalance: 0n,
        totalMoneyEarned: money,
        level: 1,
        experience: 0,
        pointsBalance: 0,
        totalPointsEarned: 0,
        reservedLimit: 0,
        totalGamesPlayed: 0,
        totalGamesWon: 0,
        currentStreak: 0,
        longestStreak: 0,
        lastDailyClaimAt: null,
        lastWeeklyClaimAt: null,
        lastMonthlyClaimAt: null,
        ...betaResetData,
      },
    });
  }

  async clearBetaArchives(tx: PrismaTransactionClient): Promise<void> {
    await tx.seasonLeaderboardSnapshot.deleteMany();
    await tx.seasonArchive.deleteMany();
  }

  async updateProfileStatesBatch(
    updates: readonly { id: string; rpgState: Prisma.InputJsonValue }[],
    tx: PrismaTransactionClient,
  ): Promise<void> {
    for (let offset = 0; offset < updates.length; offset += UPDATE_CHUNK_SIZE) {
      await Promise.all(
        updates.slice(offset, offset + UPDATE_CHUNK_SIZE).map((item) =>
          tx.groupMemberProfile.update({
            where: { id: item.id },
            data: { rpgState: item.rpgState },
            select: { id: true },
          }),
        ),
      );
    }
  }

  listGroupStates(tx: PrismaTransactionClient) {
    return tx.tenantGroup.findMany({
      select: {
        groupJid: true,
        groupEventState: true,
        status: true,
        isBlocked: true,
        expiresAt: true,
      },
    });
  }

  resetGroups(treasuryBalance: bigint, tx: PrismaTransactionClient) {
    return tx.tenantGroup.updateMany({
      data: {
        treasuryBalance,
        worldBossState: Prisma.DbNull,
        taintedForSeasonNumber: null,
      },
    });
  }

  async updateGroupEventsBatch(
    updates: readonly { groupJid: string; groupEventState: Prisma.InputJsonObject }[],
    tx: PrismaTransactionClient,
  ): Promise<void> {
    for (let offset = 0; offset < updates.length; offset += UPDATE_CHUNK_SIZE) {
      await Promise.all(
        updates.slice(offset, offset + UPDATE_CHUNK_SIZE).map((item) =>
          tx.tenantGroup.update({
            where: { groupJid: item.groupJid },
            data: { groupEventState: item.groupEventState },
            select: { groupJid: true },
          }),
        ),
      );
    }
  }

  resetClans(tx: PrismaTransactionClient) {
    return tx.groupClan.updateMany({ data: { treasuryBalance: 0n, level: 1, warWins: 0 } });
  }

  deleteRedeemCodes(tx: PrismaTransactionClient) {
    return tx.groupRedeemCode.deleteMany();
  }
}

export const seasonRepository = new SeasonRepository();
