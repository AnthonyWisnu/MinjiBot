import { lockClanRows } from "../../../repositories/economyLocks.repository";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
} from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { roleGuard } from "../../../guards/roleGuard";
import { parseClanMembers } from "../../../repositories/groupClan.repository";
import {
  clampMoneyCredit,
  formatRemainingDuration,
  minBigInt,
  percentOfBigInt,
} from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { toWibDateKey } from "../../../utils/wibDate";
import { resolveEffectiveLevel } from "../../member/level.service";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { CLAN_WAR_COOLDOWN_MS } from "../cooldownCatalog";
import { calculatePlayerCombatPower } from "../rpgInfinite.service";
import { parseRpgState } from "../rpgState";
import {
  MAX_CLAN_WAR_COOLDOWNS_PER_GROUP,
  CLAN_POWER_BONUS_PER_LEVEL_PERCENT,
  CLAN_WAR_LOOT_PERCENT,
  CLAN_WAR_MAX_LOOT,
  CLAN_WAR_TAX_PERCENT,
  CLAN_WAR_WIN_BONUS_MONEY,
  CLAN_WAR_WIN_BONUS_XP,
  CLAN_WAR_MIN_ELIGIBLE_MEMBERS,
  CLAN_WAR_TOP_POWER_SLOTS,
  CLAN_WAR_DEFENDER_COOLDOWN_MS,
  CLAN_WAR_DAILY_WINS_CAP,
} from "./politics.constants";
import type { ClanWarResult } from "./politics.types";
import { slugifyClanTarget, pruneMapOldest } from "./politics.rules";
import { ClanProgression } from "./clanProgression";

export abstract class ClanWar extends ClanProgression {
  async startClanWar(
    groupJid: string,
    actorJid: string,
    targetClanQuery: string,
    now: Date = new Date(),
  ): Promise<ClanWarResult> {
    return this.politicsMutex.run(groupJid, async () => {
      const normActor = normalizeUserJid(actorJid);
      const nowMs = now.getTime();
      const attackerClan = await this.clanRepo.findByMember(groupJid, normActor);
      if (!attackerClan) {
        throw new AppUserError("Kamu belum bergabung di geng mana pun.");
      }
      if (attackerClan.leaderJid !== normActor) {
        throw new AppUserError("Hanya Ketua Geng yang dapat mendeklarasikan *.gengwar*!");
      }

      const cleanedTarget = targetClanQuery.trim();
      if (!cleanedTarget) {
        throw new AppUserError("Sebutkan nama geng lawan. Contoh: *.gengwar Garuda*");
      }

      const slug = slugifyClanTarget(cleanedTarget);
      let defenderClan = slug ? await this.clanRepo.findBySlug(groupJid, slug) : null;
      if (!defenderClan) {
        const allClans = await this.clanRepo.listByGroup(groupJid);
        const lower = cleanedTarget.toLowerCase();
        defenderClan =
          allClans.find(
            (c) => c.name.toLowerCase() === lower || c.name.toLowerCase().includes(lower),
          ) ?? null;
      }

      if (!defenderClan) {
        throw new AppUserError(
          `Geng *${cleanedTarget}* tidak ditemukan di grup ini. Cek daftar geng lewat *.geng top*.`,
        );
      }
      if (defenderClan.id === attackerClan.id) {
        throw new AppUserError("Tidak bisa mengajak perang gengmu sendiri!");
      }
      if (defenderClan.treasuryBalance < 50_000n) {
        throw new AppUserError(
          `Kas geng *${defenderClan.name}* kosong/terlalu kecil (min. Rp 50.000) untuk dideklarasikan perang!`,
        );
      }

      await this.hydratePoliticsState(groupJid);
      const groupWarCooldowns = this.clanWarCooldownsByGroup.get(groupJid);
      const lastWarAt = groupWarCooldowns?.get(attackerClan.id) ?? 0;
      if (lastWarAt > 0 && nowMs - lastWarAt < CLAN_WAR_COOLDOWN_MS) {
        const rem = CLAN_WAR_COOLDOWN_MS - (nowMs - lastWarAt);
        throw new AppUserError(
          `Pasukan geng *${attackerClan.name}* masih memulihkan stamina. Perang berikutnya tersedia ${formatRemainingDuration(rem)} lagi.`,
        );
      }
      const defenderCdKey = `def:${defenderClan.id}`;
      const lastDefendedAt = groupWarCooldowns?.get(defenderCdKey) ?? 0;
      if (lastDefendedAt > 0 && nowMs - lastDefendedAt < CLAN_WAR_DEFENDER_COOLDOWN_MS) {
        const rem = CLAN_WAR_DEFENDER_COOLDOWN_MS - (nowMs - lastDefendedAt);
        throw new AppUserError(
          `Geng *${defenderClan.name}* masih dalam masa pemulihan pertahanan (8 jam). Dapat diserang lagi dalam ${formatRemainingDuration(rem)}.`,
        );
      }

      const attackerMembers = [...new Set(parseClanMembers(attackerClan.memberJids))];
      const defenderMembers = [...new Set(parseClanMembers(defenderClan.memberJids))];
      const allUserJids = Array.from(new Set([...attackerMembers, ...defenderMembers]));
      const profiles = await this.profileRepo.listByGroupAndUsers(groupJid, allUserJids);
      const profileMap = new Map<string, GroupMemberProfile>(profiles.map((p) => [p.userJid, p]));

      // V3.5: Power geng dihitung dari rata-rata Top-5 petarung terbaik (adil untuk geng 2-5 org vs geng 15 org)
      const computeTeamPower = (
        members: string[],
        clanLevel: number,
      ): { power: number; mvpJid: string | null } => {
        const scored = members
          .map((jid) => {
            const prof = profileMap.get(jid);
            const memberPower = prof
              ? calculatePlayerCombatPower(
                  resolveEffectiveLevel(prof),
                  parseRpgState(prof.rpgState),
                  undefined,
                  nowMs,
                )
              : 25;
            return { jid, memberPower };
          })
          .sort((a, b) => b.memberPower - a.memberPower);

        const topSlice = scored.slice(0, CLAN_WAR_TOP_POWER_SLOTS);
        const avgPower =
          topSlice.length > 0
            ? topSlice.reduce((sum, item) => sum + item.memberPower, 0) / topSlice.length
            : 25;
        const base = Math.max(100, avgPower * CLAN_WAR_TOP_POWER_SLOTS);
        const levelMult = 1 + (Math.max(1, clanLevel) * CLAN_POWER_BONUS_PER_LEVEL_PERCENT) / 100;
        const tacticalFactor = this.random.intBetween(85, 115) / 100;
        return {
          power: Math.round(base * levelMult * tacticalFactor),
          mvpJid: topSlice[0]?.jid ?? members[0] ?? null,
        };
      };

      const eligible = (members: string[]) =>
        members.filter((jid) => {
          if (roleGuard.isSuperOwner(jid)) return false;
          const prof = profileMap.get(jid);
          return prof ? resolveEffectiveLevel(prof) >= 15 : false;
        });
      const eligibleAttackers = eligible(attackerMembers);
      const eligibleDefenders = eligible(defenderMembers);
      if (
        eligibleAttackers.length < CLAN_WAR_MIN_ELIGIBLE_MEMBERS ||
        eligibleDefenders.length < CLAN_WAR_MIN_ELIGIBLE_MEMBERS
      ) {
        throw new AppUserError(
          `Perang geng memerlukan minimal ${String(CLAN_WAR_MIN_ELIGIBLE_MEMBERS)} anggota Lv.15+ di masing-masing geng (gengmu: ${String(eligibleAttackers.length)}/${String(CLAN_WAR_MIN_ELIGIBLE_MEMBERS)}, lawan: ${String(eligibleDefenders.length)}/${String(CLAN_WAR_MIN_ELIGIBLE_MEMBERS)}).`,
        );
      }
      const atkLevel = Math.max(1, attackerClan.level);
      const defLevel = Math.max(1, defenderClan.level);
      const atkCalc = computeTeamPower(eligibleAttackers, atkLevel);
      const defCalc = computeTeamPower(eligibleDefenders, defLevel);

      const attackerWon = atkCalc.power >= defCalc.power;
      const winnerClan = attackerWon ? attackerClan : defenderClan;
      const loserClan = attackerWon ? defenderClan : attackerClan;
      const winnerMembers = (attackerWon ? eligibleAttackers : eligibleDefenders).slice(0, 15);

      const correlationId = generateCorrelationId();
      const txRes = await this.db.$transaction(async (tx) => {
        await this.lockPoliticsInTx(tx, groupJid);
        await lockClanRows(tx, [winnerClan.id, loserClan.id]);
        await lockMemberProfilesInTx(tx, groupJid, ...allUserJids);
        const freshWinner = tx.groupClan
          ? await tx.groupClan.findUniqueOrThrow({ where: { id: winnerClan.id } })
          : winnerClan;
        const freshLoser = tx.groupClan
          ? await tx.groupClan.findUniqueOrThrow({ where: { id: loserClan.id } })
          : loserClan;
        const pot = minBigInt(
          percentOfBigInt(freshLoser.treasuryBalance, CLAN_WAR_LOOT_PERCENT),
          CLAN_WAR_MAX_LOOT,
        );
        if (freshLoser.treasuryBalance < 50_000n || pot <= 0n) {
          throw new AppUserError("Kas geng lawan tidak mencukupi untuk dirampas lewat perang.");
        }
        // Pajak perang 10% ke Kas Negara untuk mencegah cuci uang bebas pajak via gengwar
        const warTax = percentOfBigInt(pot, CLAN_WAR_TAX_PERCENT);
        const netPot = pot > warTax ? pot - warTax : 0n;
        const rewardEach = minBigInt(
          CLAN_WAR_WIN_BONUS_MONEY,
          netPot / BigInt(winnerMembers.length),
        );
        let paidToMembers = 0n;
        const rewardedMemberJids: string[] = [];
        for (const memberJid of winnerMembers) {
          const profile = await this.profileRepo.findOrCreate(groupJid, memberJid, tx);
          const safeBonus = clampMoneyCredit(profile.moneyBalance, rewardEach);
          const updated = await tx.groupMemberProfile.update({
            where: { id: profile.id },
            data: {
              ...(safeBonus > 0n
                ? {
                    moneyBalance: { increment: safeBonus },
                    totalMoneyEarned: { increment: safeBonus },
                  }
                : {}),
              experience: { increment: CLAN_WAR_WIN_BONUS_XP },
            },
          });
          if (safeBonus > 0n) {
            await this.txRepo.create(
              {
                profileId: profile.id,
                groupJid,
                userJid: memberJid,
                asset: MemberTransactionAsset.MONEY,
                type: MemberTransactionType.RPG_EARN,
                amount: safeBonus,
                balanceBefore: profile.moneyBalance,
                balanceAfter: updated.moneyBalance,
                correlationId,
                note: `geng_war_win:${loserClan.slug}`,
              },
              tx,
            );
          }
          await this.txRepo.create(
            {
              profileId: profile.id,
              groupJid,
              userJid: memberJid,
              asset: MemberTransactionAsset.EXPERIENCE,
              type: MemberTransactionType.GAME_REWARD,
              amount: CLAN_WAR_WIN_BONUS_XP,
              balanceBefore: profile.experience,
              balanceAfter: updated.experience,
              correlationId,
              note: `geng_war_win:${loserClan.slug}`,
            },
            tx,
          );
          if (safeBonus > 0n) {
            await applyIncomePolicyInTx({
              tx,
              profile: updated,
              grossIncome: safeBonus,
              correlationId,
              txRepo: this.txRepo,
              now,
            });
          }
          paidToMembers += safeBonus;
          rewardedMemberJids.push(memberJid);
        }

        if (warTax > 0n) {
          await this.creditTreasuryInTx(tx, groupJid, warTax);
        }
        const clanCredit = clampMoneyCredit(freshWinner.treasuryBalance, netPot - paidToMembers);
        const treasuryLoot = clanCredit + paidToMembers + warTax;
        let updatedGroupWarCooldowns = this.clanWarCooldownsByGroup.get(groupJid);
        if (!updatedGroupWarCooldowns) {
          updatedGroupWarCooldowns = new Map<string, number>();
          this.clanWarCooldownsByGroup.set(groupJid, updatedGroupWarCooldowns);
        }
        const todayKey = toWibDateKey(now);
        const dailyWinKey = `wins:${todayKey}:${freshWinner.id}`;
        const winsToday = updatedGroupWarCooldowns.get(dailyWinKey) ?? 0;
        const canCreditWarWin = winsToday < CLAN_WAR_DAILY_WINS_CAP;
        const wins = {
          ...(canCreditWarWin ? { warWins: { increment: 1 } } : {}),
          treasuryBalance: { increment: clanCredit },
        };
        const debit = { treasuryBalance: { decrement: treasuryLoot } };
        if (tx.groupClan) {
          const debited = await tx.groupClan.updateMany({
            where: { id: freshLoser.id, treasuryBalance: { gte: treasuryLoot } },
            data: debit,
          });
          if (debited.count !== 1)
            throw new AppUserError("Kas geng lawan berubah. Ulangi deklarasi perang.");
          await tx.groupClan.updateMany({ where: { id: freshWinner.id }, data: wins });
        } else {
          await this.clanRepo.update(freshLoser.id, debit);
          await this.clanRepo.update(freshWinner.id, wins);
        }
        updatedGroupWarCooldowns.set(attackerClan.id, nowMs);
        updatedGroupWarCooldowns.set(defenderCdKey, nowMs);
        if (canCreditWarWin) {
          updatedGroupWarCooldowns.set(dailyWinKey, winsToday + 1);
        }
        for (const existingKey of updatedGroupWarCooldowns.keys()) {
          if (existingKey.startsWith("wins:") && !existingKey.startsWith(`wins:${todayKey}:`)) {
            updatedGroupWarCooldowns.delete(existingKey);
          }
        }
        pruneMapOldest(updatedGroupWarCooldowns, MAX_CLAN_WAR_COOLDOWNS_PER_GROUP);
        await this.persistPoliticsState(groupJid, nowMs, tx);

        return {
          treasuryLoot,
          warTax,
          memberBonusActual: rewardEach,
          rewardedMemberJids,
          winnerWarWins: freshWinner.warWins + (canCreditWarWin ? 1 : 0),
          winnerAfterTreasury: freshWinner.treasuryBalance + clanCredit,
          loserAfterTreasury: freshLoser.treasuryBalance - treasuryLoot,
        };
      });

      return {
        attackerClanName: attackerClan.name,
        defenderClanName: defenderClan.name,
        attackerLevel: atkLevel,
        defenderLevel: defLevel,
        attackerMemberCount: attackerMembers.length,
        defenderMemberCount: defenderMembers.length,
        attackerPower: atkCalc.power,
        defenderPower: defCalc.power,
        attackerWon,
        winnerClanName: winnerClan.name,
        loserClanName: loserClan.name,
        winnerWarWins: txRes.winnerWarWins,
        treasuryLoot: txRes.treasuryLoot,
        warTax: txRes.warTax,
        winnerTreasuryAfter: txRes.winnerAfterTreasury,
        loserTreasuryAfter: txRes.loserAfterTreasury,
        memberBonusMoney: txRes.memberBonusActual,
        memberBonusXp: CLAN_WAR_WIN_BONUS_XP,
        rewardedMemberJids: txRes.rewardedMemberJids,
        attackerMvpJid: atkCalc.mvpJid,
        defenderMvpJid: defCalc.mvpJid,
      };
    });
  }
}
