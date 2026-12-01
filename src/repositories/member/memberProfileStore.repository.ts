import { TenantStatus, type GroupMemberProfile, type Prisma } from "@prisma/client";
import { prisma, type PrismaTransactionClient } from "../prismaClient";

type Client = typeof prisma | PrismaTransactionClient;

export const INITIAL_LIMIT_BALANCE = 100;
export const INITIAL_MONEY_BALANCE = 25_000n;

export class MemberProfileStore {
  constructor(protected readonly client: Client = prisma) {}


  // Lazy-create: dipanggil saat member pertama kali berinteraksi di grup.
  // Tidak mereset saldo jika profil sudah ada.
  async findOrCreate(
    groupJid: string,
    userJid: string,
    tx?: PrismaTransactionClient,
  ): Promise<GroupMemberProfile> {
    const client = tx ?? this.client;

    try {
      return await client.groupMemberProfile.upsert({
        where: { groupJid_userJid: { groupJid, userJid } },
        create: {
          groupJid,
          userJid,
          limitBalance: INITIAL_LIMIT_BALANCE,
          totalLimitsEarned: INITIAL_LIMIT_BALANCE,
          moneyBalance: INITIAL_MONEY_BALANCE,
          totalMoneyEarned: INITIAL_MONEY_BALANCE,
        },
        update: {},
      });
    } catch (error: unknown) {
      const maybePrismaError = error as { code?: string };
      if (maybePrismaError.code === "P2002") {
        return client.groupMemberProfile.findUniqueOrThrow({
          where: { groupJid_userJid: { groupJid, userJid } },
        });
      }
      throw error;
    }
  }

  // Read-only lookup: tidak membuat profil baru jika belum ada.
  findByGroupAndUser(
    groupJid: string,
    userJid: string,
    tx?: PrismaTransactionClient,
  ): Promise<GroupMemberProfile | null> {
    const client = tx ?? this.client;

    return client.groupMemberProfile.findUnique({
      where: { groupJid_userJid: { groupJid, userJid } },
    });
  }

  // Untuk private chat resolution: cari semua profil user di semua grup tenant aktif.
  // Urut limitBalance DESC sehingga profil dengan limit terbesar ada di index 0.
  findActiveByUser(userJid: string, now = new Date()): Promise<GroupMemberProfile[]> {
    return this.client.groupMemberProfile.findMany({
      where: {
        userJid,
        tenantGroup: {
          status: TenantStatus.ACTIVE,
          isBlocked: false,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
      },
      orderBy: { limitBalance: "desc" },
    });
  }

  // Top-up idempotent satu kali untuk member lama yang totalLimitsEarned & limitBalance < minLimit
  async topUpLegacyMembersToMinimumLimit(minLimit = INITIAL_LIMIT_BALANCE): Promise<number> {
    const result = await this.client.groupMemberProfile.updateMany({
      where: {
        totalLimitsEarned: { lt: minLimit },
        limitBalance: { lt: minLimit },
      },
      data: {
        limitBalance: minLimit,
        totalLimitsEarned: minLimit,
      },
    });
    return result.count;
  }

  // Update atomik saldo - dipakai oleh service layer di dalam Prisma transaction atau langsung.
  updateBalances(
    id: string,
    data: Prisma.GroupMemberProfileUpdateInput,
    tx?: PrismaTransactionClient,
  ): Promise<GroupMemberProfile> {
    const client = tx ?? this.client;
    return client.groupMemberProfile.update({ where: { id }, data });
  }

  // Tambah limit ke semua member dalam satu grup secara atomik.
  addLimitToAll(
    groupJid: string,
    amount: number,
    tx?: PrismaTransactionClient,
  ): Promise<{ count: number }> {
    const client = tx ?? this.client;
    return client.groupMemberProfile.updateMany({
      where: { groupJid },
      data: {
        limitBalance: { increment: amount },
        totalLimitsEarned: { increment: amount },
      },
    });
  }

  // Catat aktivitas pesan member (non-blocking)
  async recordActivity(groupJid: string, userJid: string): Promise<void> {
    await this.recordActivityBatch(groupJid, userJid, 1);
  }

  // Batch recording untuk ActivityBufferService (mengurangi beban SQL)
  async recordActivityBatch(
    groupJid: string,
    userJid: string,
    count: number,
    lastActiveAt: Date = new Date(),
    displayName?: string | null,
  ): Promise<void> {
    const namePatch = displayName ? { displayName } : {};
    try {
      await this.client.groupMemberProfile.upsert({
        where: { groupJid_userJid: { groupJid, userJid } },
        create: {
          groupJid,
          userJid,
          ...namePatch,
          limitBalance: INITIAL_LIMIT_BALANCE,
          totalLimitsEarned: INITIAL_LIMIT_BALANCE,
          moneyBalance: INITIAL_MONEY_BALANCE,
          totalMoneyEarned: INITIAL_MONEY_BALANCE,
          messageCount: count,
          lastActiveAt,
        },
        update: {
          ...(count > 0 ? { messageCount: { increment: count } } : {}),
          ...namePatch,
          lastActiveAt,
        },
      });
    } catch (error: unknown) {
      const maybePrismaError = error as { code?: string };
      if (maybePrismaError.code === "P2002") {
        await this.client.groupMemberProfile.update({
          where: { groupJid_userJid: { groupJid, userJid } },
          data: {
            ...(count > 0 ? { messageCount: { increment: count } } : {}),
            ...namePatch,
            lastActiveAt,
          },
        });
      } else {
        throw error;
      }
    }
  }

  // Daftar profil member yang terakhir aktif di grup - untuk .traktir / .bagianggaran
  listRecentActiveProfiles(
    groupJid: string,
    excludeUserJid: string,
    limit = 10,
  ): Promise<GroupMemberProfile[]> {
    return this.client.groupMemberProfile.findMany({
      where: {
        groupJid,
        userJid: { not: excludeUserJid },
      },
      orderBy: [{ lastActiveAt: "desc" }, { updatedAt: "desc" }],
      take: limit,
    });
  }

  // Daftar seluruh profil member dalam satu grup - untuk .ekonomigrup
  listAllByGroup(groupJid: string): Promise<GroupMemberProfile[]> {
    return this.client.groupMemberProfile.findMany({
      where: { groupJid },
    });
  }

  // Ambil daftar profil berdasarkan daftar userJid dalam satu grup - untuk .gengwar
  listByGroupAndUsers(
    groupJid: string,
    userJids: string[],
    tx?: PrismaTransactionClient,
  ): Promise<GroupMemberProfile[]> {
    if (userJids.length === 0) {
      return Promise.resolve([]);
    }
    const client = tx ?? this.client;
    return client.groupMemberProfile.findMany({
      where: {
        groupJid,
        userJid: { in: userJids },
      },
    });
  }
}
