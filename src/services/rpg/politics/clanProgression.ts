import { MemberTransactionAsset, MemberTransactionType, type GroupClan } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { lockClanRows } from "../../../repositories/economyLocks.repository";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertNotInUgd } from "../economy/playerStatus.guard";
import { formatRemainingDuration, formatRupiah } from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { CLAN_BUFF_COOLDOWN_MS } from "../cooldownCatalog";
import { BUFF_MAX_STACK_MS } from "../raidFarmBuffBounty.service";
import {
  getRemainingCooldownMs,
  MAX_PLAYER_HP,
  parseRpgState,
  serializeRpgState,
  withBuffUntil,
  withHp,
  withUpdatedCooldown,
} from "../rpgState";
import { CLAN_MAX_LEVEL, CLAN_POWER_BONUS_PER_LEVEL_PERCENT } from "./politics.constants";
import type { ClanUpgradeResult, ClanBuffResult } from "./politics.types";
import { getClanUpgradeCost, getClanBuffDurationMinutes, getClanBuffXp } from "./politics.rules";
import { Coup } from "./coup";

export abstract class ClanProgression extends Coup {
  // ==================== 2. UPGRADE & PERANG GENG ====================

  async upgradeClan(groupJid: string, actorJid: string): Promise<ClanUpgradeResult> {
    const normActor = normalizeUserJid(actorJid);
    const clan = await this.clanRepo.findByMember(groupJid, normActor);
    if (!clan) {
      throw new AppUserError(
        "Kamu belum tergabung dalam geng mana pun. Buat dulu lewat *.geng buat <nama>*!",
      );
    }
    if (clan.leaderJid !== normActor) {
      throw new AppUserError("Hanya Ketua Geng yang berhak melakukan *.gengupgrade*.");
    }

    const currentLevel = Math.max(1, clan.level);
    if (currentLevel >= CLAN_MAX_LEVEL) {
      throw new AppUserError(
        `Geng *${clan.name}* sudah mencapai level maksimal (Lv.${String(CLAN_MAX_LEVEL)})!`,
      );
    }

    const cost = getClanUpgradeCost(currentLevel);
    if (clan.treasuryBalance < cost) {
      throw new AppUserError(
        `Kas Geng tidak cukup untuk upgrade ke Lv.${String(currentLevel + 1)}. Butuh ${formatRupiah(cost)}, kas saat ini: ${formatRupiah(clan.treasuryBalance)}. Donasi dulu lewat *.geng donasi <jumlah>*!`,
      );
    }

    let updatedClan: GroupClan;
    try {
      updatedClan = await this.db.$transaction(async (tx) => {
        await lockClanRows(tx, [clan.id]);
        if (tx.groupClan) {
          const res = await tx.groupClan.updateMany({
            where: {
              id: clan.id,
              level: clan.level,
              treasuryBalance: { gte: cost },
            },
            data: {
              treasuryBalance: { decrement: cost },
              level: { increment: 1 },
            },
          });
          if (res.count === 0) {
            throw new AppUserError("Kas Geng tidak cukup atau level geng baru saja berubah.");
          }
          return tx.groupClan.findUniqueOrThrow({ where: { id: clan.id } });
        }
        return this.clanRepo.update(clan.id, {
          treasuryBalance: { decrement: cost },
          level: { increment: 1 },
        });
      });
    } catch (error: unknown) {
      if (error instanceof AppUserError) throw error;
      throw error;
    }

    const newLevel = Math.max(currentLevel + 1, updatedClan.level);
    return {
      clanName: updatedClan.name,
      oldLevel: currentLevel,
      newLevel,
      costPaid: cost,
      remainingTreasury: updatedClan.treasuryBalance,
      warPowerBonusPercent: newLevel * CLAN_POWER_BONUS_PER_LEVEL_PERCENT,
      buffDurationMinutes: getClanBuffDurationMinutes(newLevel),
    };
  }

  async claimClanBuff(
    groupJid: string,
    userJid: string,
    now: Date = new Date(),
  ): Promise<ClanBuffResult> {
    const normUser = normalizeUserJid(userJid);
    const nowMs = now.getTime();
    const clan = await this.clanRepo.findByMember(groupJid, normUser);
    if (!clan) {
      throw new AppUserError(
        "Kamu belum bergabung di geng mana pun. Gabung dulu lewat *.geng gabung <nama>*!",
      );
    }

    const clanLevel = Math.max(1, clan.level);
    const buffMinutes = getClanBuffDurationMinutes(clanLevel);
    const buffMs = buffMinutes * 60 * 1000;
    const xpGained = getClanBuffXp(clanLevel);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);
      assertNotInUgd(state, nowMs, "mengklaim buff geng");
      const remCd = getRemainingCooldownMs(state, "gengbuff", CLAN_BUFF_COOLDOWN_MS, nowMs);
      if (remCd > 0) {
        throw new AppUserError(
          `Buff geng baru saja diklaim. Tunggu ${formatRemainingDuration(remCd)} lagi.`,
        );
      }

      const currentJamuEnd = Math.max(nowMs, state.buffs.jamukuat);
      const nextJamuEnd = Math.min(nowMs + BUFF_MAX_STACK_MS, currentJamuEnd + buffMs);

      let nextState = withHp(state, MAX_PLAYER_HP);
      nextState = withBuffUntil(nextState, "jamukuat", nextJamuEnd);
      nextState = withUpdatedCooldown(nextState, "gengbuff", nowMs);

      const updated = await tx.groupMemberProfile.update({
        where: { id: profile.id },
        data: {
          experience: { increment: xpGained },
          rpgState: serializeRpgState(nextState),
        },
      });

      await this.txRepo.create(
        {
          profileId: profile.id,
          groupJid,
          userJid: normUser,
          asset: MemberTransactionAsset.EXPERIENCE,
          type: MemberTransactionType.GAME_REWARD,
          amount: xpGained,
          balanceBefore: profile.experience,
          balanceAfter: updated.experience,
          correlationId,
          note: `geng_buff_lv${String(clanLevel)}`,
        },
        tx,
      );

      return {
        clanName: clan.name,
        clanLevel,
        hpAfter: MAX_PLAYER_HP,
        xpGained,
        buffMinutesAdded: buffMinutes,
        jamuRemainingMs: Math.max(0, nextJamuEnd - nowMs),
      };
    });
  }
}
