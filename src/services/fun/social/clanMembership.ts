import { lockClanRows, lockTenantOperation } from "../../../repositories/economyLocks.repository";
import { lockMemberProfilesInTx } from "../../rpg/economy/concurrencyLock.helper";
import { assertEligibleForP2pEconomy } from "../../rpg/economy/p2pSecurity.guard";
import { MemberTransactionAsset, MemberTransactionType, type GroupClan } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { parseClanMembers } from "../../../repositories/groupClan.repository";
import { formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import {
  CLAN_CREATE_PRICE,
  CLAN_MAX_PER_GROUP,
  CLAN_MAX_MEMBERS,
  CLAN_MIN_DONATION,
} from "./social.constants";
import { slugifyClanName } from "./auction.persistence";
import { Marriage } from "./marriage";

export abstract class ClanMembership extends Marriage {
  // ======================== GENG / KLAN GRUP ========================

  async createClan(groupJid: string, leaderJid: string, rawName: string): Promise<GroupClan> {
    const name = rawName.replace(/\s+/g, " ").trim();
    const slug = slugifyClanName(name);
    if (name.length < 3 || name.length > 24 || !slug) {
      throw new AppUserError(
        "Nama geng harus 3-24 karakter huruf/angka. Contoh: *.geng buat Elit Grup*",
      );
    }

    const normLeader = normalizeUserJid(leaderJid);
    const correlationId = generateCorrelationId();
    return this.db.$transaction(async (tx) => {
      await lockTenantOperation(tx, groupJid, "politics");
      await lockMemberProfilesInTx(tx, groupJid, normLeader);

      const clansInGroup = tx.groupClan?.findMany
        ? await tx.groupClan.findMany({ where: { groupJid } })
        : await this.clanRepo.listByGroup(groupJid);
      const existingMember =
        clansInGroup.find((c) => parseClanMembers(c.memberJids).includes(normLeader)) ?? null;
      if (existingMember) {
        throw new AppUserError(
          `Kamu sudah bergabung di geng *${existingMember.name}*. Keluar dulu dengan *.geng keluar*.`,
        );
      }

      const existingSlug = tx.groupClan?.findUnique
        ? await tx.groupClan.findUnique({ where: { groupJid_slug: { groupJid, slug } } })
        : await this.clanRepo.findBySlug(groupJid, slug);
      if (existingSlug) {
        throw new AppUserError(`Nama geng *${name}* sudah dipakai di grup ini.`);
      }

      const count = tx.groupClan?.count
        ? await tx.groupClan.count({ where: { groupJid } })
        : clansInGroup.length;
      if (count >= CLAN_MAX_PER_GROUP) {
        throw new AppUserError(
          `Maksimal ${String(CLAN_MAX_PER_GROUP)} geng per grup sudah tercapai.`,
        );
      }

      const profile = await this.profileRepo.findOrCreate(groupJid, normLeader, tx);
      if (profile.moneyBalance < CLAN_CREATE_PRICE) {
        throw new AppUserError(
          `Biaya mendirikan geng adalah ${formatRupiah(CLAN_CREATE_PRICE)} (dompetmu: ${formatRupiah(profile.moneyBalance)}).`,
        );
      }

      let updated: { moneyBalance: bigint };
      if (tx.groupMemberProfile.updateMany && tx.groupMemberProfile.findUniqueOrThrow) {
        const deb = await tx.groupMemberProfile.updateMany({
          where: { id: profile.id, moneyBalance: { gte: CLAN_CREATE_PRICE } },
          data: { moneyBalance: { decrement: CLAN_CREATE_PRICE } },
        });
        if (deb.count === 0) {
          throw new AppUserError("Saldo dompet tidak cukup untuk mendirikan geng.");
        }
        updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      } else {
        updated = await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: { moneyBalance: { decrement: CLAN_CREATE_PRICE } },
        });
      }

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normLeader,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.RPG_LOSS,
          amount: -CLAN_CREATE_PRICE,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updated.moneyBalance,
          correlationId,
          note: `clan_create:${slug}`,
        },
        tx,
      );

      if (tx.groupClan?.create) {
        return tx.groupClan.create({
          data: {
            groupJid,
            name,
            slug,
            leaderJid: normLeader,
            memberJids: [normLeader],
          },
        });
      }
      return this.clanRepo.create({
        groupJid,
        name,
        slug,
        leaderJid: normLeader,
        memberJids: [normLeader],
      });
    });
  }

  async joinClan(groupJid: string, userJid: string, rawName: string): Promise<GroupClan> {
    const slug = slugifyClanName(rawName);
    if (!slug) {
      throw new AppUserError("Masukkan nama geng tujuan. Contoh: *.geng join Elit Grup*");
    }

    const normUser = normalizeUserJid(userJid);
    return this.db.$transaction(async (tx) => {
      await lockTenantOperation(tx, groupJid, "politics");
      const clansInGroup = tx.groupClan?.findMany
        ? await tx.groupClan.findMany({ where: { groupJid } })
        : await this.clanRepo.listByGroup(groupJid);
      const current =
        clansInGroup.find((c) => parseClanMembers(c.memberJids).includes(normUser)) ?? null;
      if (current) {
        throw new AppUserError(
          `Kamu sudah anggota geng *${current.name}*. Keluar dulu dengan *.geng keluar*.`,
        );
      }

      const clan = tx.groupClan?.findUnique
        ? await tx.groupClan.findUnique({ where: { groupJid_slug: { groupJid, slug } } })
        : await this.clanRepo.findBySlug(groupJid, slug);
      if (!clan) {
        throw new AppUserError(
          `Geng *${rawName.trim()}* tidak ditemukan. Cek daftar dengan *.geng top*.`,
        );
      }

      await lockClanRows(tx, [clan.id]);
      const freshClan = tx.groupClan?.findUnique
        ? (await tx.groupClan.findUnique({ where: { groupJid_slug: { groupJid, slug } } })) ?? clan
        : clan;
      const members = parseClanMembers(freshClan.memberJids);
      if (members.includes(normUser)) {
        throw new AppUserError(`Kamu sudah anggota geng *${freshClan.name}*.`);
      }
      if (members.length >= CLAN_MAX_MEMBERS) {
        throw new AppUserError(
          `Geng *${freshClan.name}* sudah penuh (${String(CLAN_MAX_MEMBERS)} anggota).`,
        );
      }

      const nextMembers = [...members, normUser];
      if (tx.groupClan?.update) {
        return tx.groupClan.update({ where: { id: freshClan.id }, data: { memberJids: nextMembers } });
      }
      return this.clanRepo.update(freshClan.id, { memberJids: nextMembers });
    });
  }

  async leaveClan(
    groupJid: string,
    userJid: string,
  ): Promise<{ clanName: string; dissolved: boolean; newLeaderJid: string | null }> {
    const normUser = normalizeUserJid(userJid);
    return this.db.$transaction(async (tx) => {
      await lockTenantOperation(tx, groupJid, "politics");
      const clansInGroup = tx.groupClan?.findMany
        ? await tx.groupClan.findMany({ where: { groupJid } })
        : await this.clanRepo.listByGroup(groupJid);
      const clan =
        clansInGroup.find((c) => parseClanMembers(c.memberJids).includes(normUser)) ?? null;
      if (!clan) {
        throw new AppUserError("Kamu belum bergabung di geng mana pun.");
      }

      await lockClanRows(tx, [clan.id]);
      const remaining = parseClanMembers(clan.memberJids).filter((j) => j !== normUser);
      if (remaining.length === 0) {
        if (tx.groupClan?.delete) {
          await tx.groupClan.delete({ where: { id: clan.id } });
        } else {
          await this.clanRepo.deleteById(clan.id);
        }
        return { clanName: clan.name, dissolved: true, newLeaderJid: null };
      }

      const newLeader =
        clan.leaderJid === normUser ? (remaining[0] ?? clan.leaderJid) : clan.leaderJid;
      if (tx.groupClan?.update) {
        await tx.groupClan.update({
          where: { id: clan.id },
          data: { leaderJid: newLeader, memberJids: remaining },
        });
      } else {
        await this.clanRepo.update(clan.id, {
          leaderJid: newLeader,
          memberJids: remaining,
        });
      }
      return {
        clanName: clan.name,
        dissolved: false,
        newLeaderJid: clan.leaderJid === normUser ? newLeader : null,
      };
    });
  }

  async kickClanMember(
    groupJid: string,
    actorJid: string,
    targetJid: string,
  ): Promise<{ clanName: string; kickedJid: string }> {
    const normActor = normalizeUserJid(actorJid);
    const normTarget = normalizeUserJid(targetJid);
    return this.db.$transaction(async (tx) => {
      await lockTenantOperation(tx, groupJid, "politics");
      const clansInGroup = tx.groupClan?.findMany
        ? await tx.groupClan.findMany({ where: { groupJid } })
        : await this.clanRepo.listByGroup(groupJid);
      const clan =
        clansInGroup.find((c) => parseClanMembers(c.memberJids).includes(normActor)) ?? null;
      if (clan?.leaderJid !== normActor) {
        throw new AppUserError("Hanya Ketua Geng yang bisa mengeluarkan anggota.");
      }
      if (normTarget === normActor) {
        throw new AppUserError("Ketua geng tidak bisa kick diri sendiri. Gunakan *.geng keluar*.");
      }

      await lockClanRows(tx, [clan.id]);
      const members = parseClanMembers(clan.memberJids);
      if (!members.includes(normTarget)) {
        throw new AppUserError("Member tersebut bukan anggota gengmu.");
      }

      const nextMembers = members.filter((j) => j !== normTarget);
      if (tx.groupClan?.update) {
        await tx.groupClan.update({ where: { id: clan.id }, data: { memberJids: nextMembers } });
      } else {
        await this.clanRepo.update(clan.id, { memberJids: nextMembers });
      }
      return { clanName: clan.name, kickedJid: normTarget };
    });
  }

  async donateToClan(
    groupJid: string,
    userJid: string,
    amount: bigint,
  ): Promise<{ clanName: string; newTreasury: bigint; remainingMoney: bigint }> {
    if (amount < CLAN_MIN_DONATION) {
      throw new AppUserError(`Donasi kas geng minimal ${formatRupiah(CLAN_MIN_DONATION)}.`);
    }

    const normUser = normalizeUserJid(userJid);
    const clan = await this.clanRepo.findByMember(groupJid, normUser);
    if (!clan) {
      throw new AppUserError("Kamu harus bergabung di geng terlebih dahulu untuk berdonasi.");
    }

    const correlationId = generateCorrelationId();
    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      assertEligibleForP2pEconomy(profile);
      if (profile.moneyBalance < amount) {
        throw new AppUserError(
          `Uang dompetmu tidak cukup (dompet: ${formatRupiah(profile.moneyBalance)}).`,
        );
      }

      const updatedProfile = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: { moneyBalance: { decrement: amount } },
      });

      const updatedClan = tx.groupClan
        ? await tx.groupClan.update({
            where: { id: clan.id },
            data: { treasuryBalance: { increment: amount } },
          })
        : await this.clanRepo.update(clan.id, {
            treasuryBalance: { increment: amount },
          });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.MONEY,
          type: MemberTransactionType.GIFT_SENT,
          amount: -amount,
          balanceBefore: profile.moneyBalance,
          balanceAfter: updatedProfile.moneyBalance,
          correlationId,
          note: `clan_donate:${clan.slug}`,
        },
        tx,
      );

      return {
        clanName: clan.name,
        newTreasury: updatedClan.treasuryBalance,
        remainingMoney: updatedProfile.moneyBalance,
      };
    });
  }

  getClanInfo(groupJid: string, userJid: string, rawName?: string): Promise<GroupClan | null> {
    if (rawName?.trim()) {
      return this.clanRepo.findBySlug(groupJid, slugifyClanName(rawName));
    }
    return this.clanRepo.findByMember(groupJid, normalizeUserJid(userJid));
  }

  listTopClans(groupJid: string): Promise<GroupClan[]> {
    return this.clanRepo.listByGroup(groupJid);
  }
}
