import type { GroupMemberProfile } from "@prisma/client";
import { roleGuard } from "../../guards/roleGuard";
import { parseRpgState } from "../../services/rpg/rpgState";
import { MemberProfileStore } from "./memberProfileStore.repository";

function nonSuperOwnerFilter(): { userJid?: { notIn: string[] } } {
  const excluded = roleGuard.getAllSuperOwnerJids();
  return excluded.length > 0 ? { userJid: { notIn: excluded } } : {};
}

export class MemberProfileRankings extends MemberProfileStore {


  // Leaderboard XP - untuk .toprank
  listTopByExperience(groupJid: string, limit = 10): Promise<GroupMemberProfile[]> {
    return this.client.groupMemberProfile.findMany({
      where: { groupJid },
      orderBy: { experience: "desc" },
      take: limit,
    });
  }

  // Leaderboard poin - untuk .toppoint
  listTopByPoints(groupJid: string, limit = 10): Promise<GroupMemberProfile[]> {
    return this.client.groupMemberProfile.findMany({
      where: { groupJid },
      orderBy: { pointsBalance: "desc" },
      take: limit,
    });
  }

  // Leaderboard kekayaan total (Dompet + Bank) - untuk .toprich / .leaderboard
  async listTopByWealth(groupJid: string, limit = 10): Promise<GroupMemberProfile[]> {
    const profiles = await this.client.groupMemberProfile.findMany({
      where: { groupJid },
    });

    return profiles
      .sort((a, b) => {
        const diff = b.moneyBalance + b.bankBalance - (a.moneyBalance + a.bankBalance);
        if (diff > 0n) return 1;
        if (diff < 0n) return -1;
        return 0;
      })
      .slice(0, limit);
  }

  // Posisi caller di leaderboard kekayaan total (1-indexed). 0 jika belum punya profil.
  async getPositionByWealth(groupJid: string, userJid: string): Promise<number> {
    const profile = await this.findByGroupAndUser(groupJid, userJid);
    if (!profile) {
      return 0;
    }

    const targetWealth = profile.moneyBalance + profile.bankBalance;
    const profiles = await this.client.groupMemberProfile.findMany({
      where: { groupJid, ...nonSuperOwnerFilter() },
      select: { userJid: true, moneyBalance: true, bankBalance: true },
    });

    const countAbove = profiles.filter(
      (p) => !roleGuard.isSuperOwner(p.userJid) && p.moneyBalance + p.bankBalance > targetWealth,
    ).length;
    return countAbove + 1;
  }

  // Posisi caller di leaderboard XP (1-indexed). Mengembalikan 0 jika profil tidak ditemukan.
  async getPositionByExperience(groupJid: string, userJid: string): Promise<number> {
    const profile = await this.findByGroupAndUser(groupJid, userJid);

    if (!profile) {
      return 0;
    }

    const countAbove = await this.client.groupMemberProfile.count({
      where: { groupJid, ...nonSuperOwnerFilter(), experience: { gt: profile.experience } },
    });

    return countAbove + 1;
  }

  // Posisi caller di leaderboard poin (1-indexed). Mengembalikan 0 jika profil tidak ditemukan.
  async getPositionByPoints(groupJid: string, userJid: string): Promise<number> {
    const profile = await this.findByGroupAndUser(groupJid, userJid);

    if (!profile) {
      return 0;
    }

    const countAbove = await this.client.groupMemberProfile.count({
      where: { groupJid, ...nonSuperOwnerFilter(), pointsBalance: { gt: profile.pointsBalance } },
    });

    return countAbove + 1;
  }

  // Top aktif chat - untuk .topaktif / .topchat
  listTopByMessageCount(groupJid: string, limit = 10): Promise<GroupMemberProfile[]> {
    return this.client.groupMemberProfile.findMany({
      where: { groupJid, messageCount: { gt: 0 } },
      orderBy: { messageCount: "desc" },
      take: limit,
    });
  }

  // Ringkasan aktivitas grup - untuk .stats
  async getGroupActivityStats(groupJid: string): Promise<{
    totalMessages: number;
    activeMembers: number;
    latestActiveAt: Date | null;
  }> {
    const aggregate = await this.client.groupMemberProfile.aggregate({
      where: { groupJid },
      _sum: { messageCount: true },
      _count: { id: true },
      _max: { lastActiveAt: true },
    });

    return {
      totalMessages: aggregate._sum.messageCount ?? 0,
      activeMembers: aggregate._count.id,
      latestActiveAt: aggregate._max.lastActiveAt,
    };
  }

  // Daftar member pasif / sider - untuk .silent
  findInactiveMembers(groupJid: string, since: Date): Promise<GroupMemberProfile[]> {
    return this.client.groupMemberProfile.findMany({
      where: {
        groupJid,
        OR: [{ messageCount: 0 }, { lastActiveAt: { lt: since } }],
      },
      orderBy: { lastActiveAt: "asc" },
    });
  }

  // Daftar user JID yang aktif mengirim pesan sejak tanggal tertentu
  async listActiveUserJidsSince(groupJid: string, since: Date): Promise<string[]> {
    const active = await this.client.groupMemberProfile.findMany({
      where: {
        groupJid,
        messageCount: { gt: 0 },
        lastActiveAt: { gte: since },
      },
      select: { userJid: true },
    });

    return active.map((profile) => profile.userJid);
  }

  // Leaderboard level tertinggi - untuk .toplevel
  listTopByLevel(groupJid: string, limit = 10): Promise<GroupMemberProfile[]> {
    return this.client.groupMemberProfile.findMany({
      where: { groupJid },
      orderBy: [{ level: "desc" }, { experience: "desc" }],
      take: limit,
    });
  }

  async getPositionByLevel(groupJid: string, userJid: string): Promise<number> {
    const profile = await this.findByGroupAndUser(groupJid, userJid);
    if (!profile) return 0;

    const countAbove = await this.client.groupMemberProfile.count({
      where: {
        groupJid,
        ...nonSuperOwnerFilter(),
        OR: [
          { level: { gt: profile.level } },
          { level: profile.level, experience: { gt: profile.experience } },
        ],
      },
    });
    return countAbove + 1;
  }

  // Leaderboard daily streak - untuk .topstreak
  listTopByStreak(groupJid: string, limit = 10): Promise<GroupMemberProfile[]> {
    return this.client.groupMemberProfile.findMany({
      where: { groupJid, longestStreak: { gt: 0 } },
      orderBy: [{ longestStreak: "desc" }, { currentStreak: "desc" }],
      take: limit,
    });
  }

  async getPositionByStreak(groupJid: string, userJid: string): Promise<number> {
    const profile = await this.findByGroupAndUser(groupJid, userJid);
    if (!profile || profile.longestStreak <= 0) return 0;

    const countAbove = await this.client.groupMemberProfile.count({
      where: {
        groupJid,
        ...nonSuperOwnerFilter(),
        OR: [
          { longestStreak: { gt: profile.longestStreak } },
          { longestStreak: profile.longestStreak, currentStreak: { gt: profile.currentStreak } },
        ],
      },
    });
    return countAbove + 1;
  }

  // Leaderboard game menang terbanyak - untuk .topmenang
  listTopByGamesWon(groupJid: string, limit = 10): Promise<GroupMemberProfile[]> {
    return this.client.groupMemberProfile.findMany({
      where: { groupJid, totalGamesWon: { gt: 0 } },
      orderBy: [{ totalGamesWon: "desc" }, { experience: "desc" }],
      take: limit,
    });
  }

  async getPositionByGamesWon(groupJid: string, userJid: string): Promise<number> {
    const profile = await this.findByGroupAndUser(groupJid, userJid);
    if (!profile || profile.totalGamesWon <= 0) return 0;

    const countAbove = await this.client.groupMemberProfile.count({
      where: { groupJid, ...nonSuperOwnerFilter(), totalGamesWon: { gt: profile.totalGamesWon } },
    });
    return countAbove + 1;
  }

  // Leaderboard dermawan (sedekah + danakaget + traktir) - untuk .topdermawan
  async listTopByDonated(
    groupJid: string,
    limit = 10,
  ): Promise<{ profile: GroupMemberProfile; totalDonated: bigint }[]> {
    const profiles = await this.client.groupMemberProfile.findMany({
      where: { groupJid },
    });

    const scored: { profile: GroupMemberProfile; totalDonated: bigint }[] = [];
    for (const profile of profiles) {
      const state = parseRpgState(profile.rpgState);
      const donated = BigInt(state.totalDonated);
      if (donated > 0n) {
        scored.push({ profile, totalDonated: donated });
      }
    }

    scored.sort((a, b) => {
      if (b.totalDonated > a.totalDonated) return 1;
      if (b.totalDonated < a.totalDonated) return -1;
      return 0;
    });
    return scored.slice(0, limit);
  }

  async getPositionByDonated(groupJid: string, userJid: string): Promise<number> {
    const profile = await this.findByGroupAndUser(groupJid, userJid);
    if (!profile) return 0;
    const mine = BigInt(parseRpgState(profile.rpgState).totalDonated);
    if (mine <= 0n) return 0;

    const profiles = await this.client.groupMemberProfile.findMany({
      where: { groupJid, ...nonSuperOwnerFilter() },
      select: { userJid: true, rpgState: true },
    });
    let countAbove = 0;
    for (const row of profiles) {
      if (!roleGuard.isSuperOwner(row.userJid) && BigInt(parseRpgState(row.rpgState).totalDonated) > mine) {
        countAbove += 1;
      }
    }
    return countAbove + 1;
  }

  // Leaderboard All-Time World Boss Damage - untuk .topdamage all
  async listTopByBossDamage(
    groupJid: string,
    limit = 10,
  ): Promise<
    {
      profile: GroupMemberProfile;
      totalDamage: number;
      bossKills: number;
      bossMvpCount: number;
    }[]
  > {
    const profiles = await this.client.groupMemberProfile.findMany({
      where: { groupJid, ...nonSuperOwnerFilter() },
    });

    const scored: {
      profile: GroupMemberProfile;
      totalDamage: number;
      bossKills: number;
      bossMvpCount: number;
    }[] = [];

    for (const profile of profiles) {
      if (roleGuard.isSuperOwner(profile.userJid)) continue;
      const state = parseRpgState(profile.rpgState);
      if (state.bossDamageTotal > 0) {
        scored.push({
          profile,
          totalDamage: state.bossDamageTotal,
          bossKills: state.bossKills,
          bossMvpCount: state.bossMvpCount,
        });
      }
    }

    scored.sort((a, b) => {
      if (b.totalDamage !== a.totalDamage) return b.totalDamage - a.totalDamage;
      if (b.bossMvpCount !== a.bossMvpCount) return b.bossMvpCount - a.bossMvpCount;
      return b.bossKills - a.bossKills;
    });

    return scored.slice(0, limit);
  }
}
