import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { prisma } from "../../repositories/prismaClient";
import type { CommandContext } from "../../types/command";
import { clampMoneyCredit, formatRemainingDuration, formatRupiah, parseBigIntAmountOrAll } from "../../utils/currency";
import { applyGroupXpEvent } from "../group/groupXpEvent.cache";
import { identityResolverService } from "../identity/identityResolver.service";
import { resolveEffectiveLevel } from "../member/level.service";
import { generateCorrelationId } from "../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../rpg/economy/concurrencyLock.helper";
import { applyIncomePolicyInTx } from "../rpg/economy/incomePolicy.service";
import { assertPlayerFree } from "../rpg/economy/playerStatus.guard";
import { getRemainingCooldownMs, parseRpgState, serializeRpgState, withUpdatedCooldown } from "../rpg/rpgState";
import { CASINO_TABLE_COOLDOWN_MS, getCasinoBetCap } from "./casino/casinoBet.policy";
import { reserveCasinoXp } from "./casino/casinoXp.policy";
import { rollSlot, type SlotStatus, type SlotSymbol } from "./casino/slot.rules";
import { formatSlotResult } from "./slotGame.formatter";

export { SLOT_FRUIT_SYMBOLS, SLOT_SYMBOLS } from "./casino/slot.rules";
export type { SlotSymbol } from "./casino/slot.rules";
export const MAX_SLOT_BET = 15_000_000n;
export const MIN_SLOT_BET = 5_000n;

export interface SlotPlayResult {
  reels: [SlotSymbol, SlotSymbol, SlotSymbol];
  status: SlotStatus;
  bet: bigint;
  payout: bigint;
  xp: number;
  dailyXpUsed?: number;
  dailyXpLimit?: number;
  balance: bigint;
  isAllIn: boolean;
}

export class SlotGameService {
  constructor(
    private readonly profileRepo: GroupMemberProfileRepository = new GroupMemberProfileRepository(),
    private readonly prismaClient: typeof prisma = prisma,
    private readonly random: () => number = Math.random,
    private readonly now: () => number = Date.now,
  ) {}

  async play(context: CommandContext): Promise<string> {
    if (!context.isGroup) {
      context.markFailed?.();
      return "Game slot hanya bisa dimainkan di grup aktif.";
    }
    const raw = context.args[0]?.trim().toLowerCase();
    const isAllIn = raw === "all" || raw === "allin" || raw === "semua";
    const input = isAllIn ? "all" : raw ? parseBigIntAmountOrAll(raw) : MIN_SLOT_BET;
    if (input === null) {
      context.markFailed?.();
      return `Format taruhan slot tidak valid. Gunakan: *.slot [jumlah|allin]* (min ${formatRupiah(MIN_SLOT_BET)}).`;
    }
    const nowMs = this.now();
    const groupJid = context.chatJid;
    const hasSocket = Boolean(context.socket as unknown);
    const userJid =
      (hasSocket
        ? await identityResolverService.resolveCanonicalUserJid(
            context.socket,
            groupJid,
            context.senderUserJid,
            context.senderAltJids,
          )
        : "") || context.senderUserJid;
    const correlationId = generateCorrelationId();

    return this.prismaClient.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);
      try {
        assertPlayerFree(state, nowMs, "bermain slot");
      } catch (err: unknown) {
        context.markFailed?.();
        return err instanceof Error ? err.message : "Kamu sedang di penjara atau UGD.";
      }
      const remaining = getRemainingCooldownMs(state, "casino_table", CASINO_TABLE_COOLDOWN_MS, nowMs);
      if (remaining > 0) {
        context.markFailed?.();
        return `Tunggu ${formatRemainingDuration(remaining)} sebelum memutar slot lagi.`;
      }
      const cap = getCasinoBetCap(resolveEffectiveLevel(profile));
      const bet = input === "all" ? (profile.moneyBalance < cap ? profile.moneyBalance : cap) : input;
      if (bet < MIN_SLOT_BET || bet > cap) {
        context.markFailed?.();
        return `Taruhan harus antara ${formatRupiah(MIN_SLOT_BET)} dan ${formatRupiah(cap)}.`;
      }
      if (profile.moneyBalance < bet) {
        context.markFailed?.();
        return `Saldo dompet tidak cukup. Butuh ${formatRupiah(bet)}, dompetmu ${formatRupiah(profile.moneyBalance)}.`;
      }

      const roll = rollSlot(this.random);
      const rawPayout = bet * BigInt(roll.payoutPercent) / 100n;
      const rawDelta = rawPayout - bet;
      const delta = rawDelta > 0n ? clampMoneyCredit(profile.moneyBalance, rawDelta) : rawDelta;
      const cooldownState = withUpdatedCooldown(state, "casino_table", nowMs);
      const casinoXp = reserveCasinoXp(cooldownState, applyGroupXpEvent(groupJid, roll.xp, nowMs), nowMs);
      const update = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: bet } },
        data: {
          ...(delta >= 0n ? { moneyBalance: { increment: delta }, totalMoneyEarned: { increment: delta } }
            : { moneyBalance: { decrement: -delta } }),
          experience: { increment: casinoXp.xp }, rpgState: serializeRpgState(casinoXp.nextState),
          totalGamesPlayed: { increment: 1 },
        },
      });
      if (update.count !== 1) return "Transaksi bentrok dengan aksi lain, silakan ulangi sebentar lagi.";
      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      await tx.groupMemberTransaction.create({ data: {
        profileId: profile.id, groupJid, userJid, asset: MemberTransactionAsset.MONEY,
        type: delta >= 0n ? MemberTransactionType.GAME_REWARD : MemberTransactionType.RPG_LOSS,
        amount: delta, balanceBefore: profile.moneyBalance, balanceAfter: updated.moneyBalance,
        correlationId, note: `slot_${roll.status}`,
      } });
      if (casinoXp.xp > 0) await tx.groupMemberTransaction.create({ data: {
        profileId: profile.id, groupJid, userJid, asset: MemberTransactionAsset.EXPERIENCE,
        type: MemberTransactionType.GAME_REWARD, amount: casinoXp.xp,
        balanceBefore: profile.experience, balanceAfter: updated.experience, correlationId,
      } });
      const settled = await applyIncomePolicyInTx({
        tx, profile: updated, grossIncome: delta > 0n ? delta : 0n,
        correlationId, now: new Date(nowMs),
      });
      return formatSlotResult({
        reels: roll.reels, status: roll.status, bet, payout: bet + delta,
        xp: casinoXp.xp, dailyXpUsed: casinoXp.used, dailyXpLimit: casinoXp.limit,
        balance: settled.moneyBalance, isAllIn,
      });
    });
  }
}

export const slotGameService = new SlotGameService();
