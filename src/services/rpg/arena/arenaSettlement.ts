import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { applyGroupXpEvent } from "../../group/groupXpEvent.cache";
import {
  absBigInt,
  clampMoneyCredit,
  formatRemainingDuration,
  formatRupiah,
} from "../../../utils/currency";
import { normalizeUserJid } from "../../../utils/jid";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { resolveEffectiveLevel } from "../../member/level.service";
import { applyIncomePolicyInTx } from "../economy/incomePolicy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { assertPlayerFree } from "../economy/playerStatus.guard";
import { ARENA_COOLDOWN_MS } from "../cooldownCatalog";
import {
  getRemainingCooldownMs,
  parseRpgState,
  serializeRpgState,
  withUpdatedCooldown,
} from "../rpgState";
import { ARENA_MIN_BET, ARENA_MAX_BET } from "./arena.constants";
import { Lottery } from "./lottery";
import { reserveCasinoXp } from "../../game/casino/casinoXp.policy";
import { CASINO_TABLE_COOLDOWN_MS, getCasinoBetCap } from "../../game/casino/casinoBet.policy";

export abstract class ArenaSettlement extends Lottery {
  protected validateArenaBet(bet: bigint): void {
    if (bet < ARENA_MIN_BET || bet > ARENA_MAX_BET) {
      throw new AppUserError(
        `Taruhan arena harus antara ${formatRupiah(ARENA_MIN_BET)} sampai ${formatRupiah(ARENA_MAX_BET)}.`,
      );
    }
  }

  protected async settleArenaBet(input: {
    groupJid: string;
    userJid: string;
    cooldownKey: string;
    bet: bigint;
    netDelta: bigint;
    xpGained: number;
    note: string;
    nowMs: number;
  }): Promise<{ currentMoney: bigint; deltaApplied: bigint; xpApplied: number }> {
    const normUser = normalizeUserJid(input.userJid);
    const correlationId = generateCorrelationId();

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, input.groupJid, normUser);
      const profile = await this.profileRepo.findOrCreate(input.groupJid, normUser, tx);
      const state = parseRpgState(profile.rpgState);
      assertPlayerFree(state, input.nowMs, "bertaruh di arena");
      const cdRem = Math.max(getRemainingCooldownMs(
        state,
        input.cooldownKey,
        ARENA_COOLDOWN_MS,
        input.nowMs,
      ), getRemainingCooldownMs(state, "casino_table", CASINO_TABLE_COOLDOWN_MS, input.nowMs));
      if (cdRem > 0) {
        throw new AppUserError(`Tunggu *${formatRemainingDuration(cdRem)}* sebelum bertaruh lagi!`);
      }
      const cap = getCasinoBetCap(resolveEffectiveLevel(profile));
      if (input.bet > cap) throw new AppUserError(`Batas taruhan untuk levelmu adalah ${formatRupiah(cap)}.`);
      if (profile.moneyBalance < input.bet) {
        throw new AppUserError(
          `Uang dompet kurang! Taruhan: ${formatRupiah(input.bet)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const deltaApplied =
        input.netDelta > 0n
          ? clampMoneyCredit(profile.moneyBalance, input.netDelta)
          : input.netDelta;
      const nextState = withUpdatedCooldown(withUpdatedCooldown(state, input.cooldownKey, input.nowMs), "casino_table", input.nowMs);
      const casinoXp = reserveCasinoXp(nextState, applyGroupXpEvent(input.groupJid, input.xpGained, input.nowMs), input.nowMs);
      const xpApplied = casinoXp.xp;

      const updateData: Record<string, unknown> = {
        experience: { increment: xpApplied },
        rpgState: serializeRpgState(casinoXp.nextState),
      };
      if (deltaApplied > 0n) {
        updateData.moneyBalance = { increment: deltaApplied };
        updateData.totalMoneyEarned = { increment: deltaApplied };
      } else if (deltaApplied < 0n) {
        updateData.moneyBalance = { decrement: absBigInt(deltaApplied) };
      }

      const res = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: input.bet } },
        data: updateData,
      });
      if (res.count === 0) {
        throw new AppUserError("Transaksi bentrok dengan aksi lain, silakan ulangi sebentar lagi.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      if (deltaApplied !== 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid: input.groupJid,
            userJid: normUser,
            asset: MemberTransactionAsset.MONEY,
            type:
              deltaApplied > 0n
                ? MemberTransactionType.GAME_REWARD
                : MemberTransactionType.RPG_LOSS,
            amount: deltaApplied,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: input.note,
          },
          tx,
        );
      }

      const settled = await applyIncomePolicyInTx({
        tx,
        profile: updated,
        grossIncome: deltaApplied,
        correlationId,
        txRepo: this.txRepo,
        now: new Date(input.nowMs),
      });
      return { currentMoney: settled.moneyBalance, deltaApplied, xpApplied };
    });
  }
}
