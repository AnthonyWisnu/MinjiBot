import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";

import { roleGuard } from "../../guards/roleGuard";
import { GroupMemberProfileRepository } from "../../repositories/groupMemberProfile.repository";
import { prisma } from "../../repositories/prismaClient";
import type { CommandContext } from "../../types/command";
import {
  clampMoneyCredit,
  formatRupiah,
  scaleMoneyByLevel,
  toBigIntSafe,
} from "../../utils/currency";
import { applyGroupXpEvent } from "../group/groupXpEvent.cache";
import { levelUpNotifierService } from "../member/levelUpNotifier.service";
import { generateCorrelationId } from "../member/memberEconomy.service";
import { resolveRank } from "../member/rank.service";
import { SLOT_CONFIG } from "./gameReward.constants";

export const SLOT_FRUIT_SYMBOLS = ["🍒", "🍇", "🍉", "🍊", "🍋"] as const;
export const SLOT_SYMBOLS = [...SLOT_FRUIT_SYMBOLS, "7️⃣"] as const;
export type SlotSymbol = (typeof SLOT_SYMBOLS)[number];

export const MAX_SLOT_BET = 100_000;
const SLOT_COOLDOWN_MS = 5_000;

export interface SlotPlayResult {
  reels: [SlotSymbol, SlotSymbol, SlotSymbol];
  status: "super_jackpot" | "jackpot" | "match_two" | "loss";
  betPoints: number;
  rewardPoints: number;
  rewardMoney: bigint;
  rewardXp: number;
  balancePoints: number;
  won: boolean;
  isSuperOwner?: boolean;
  isAllIn?: boolean;
}

export class SlotGameService {
  private readonly recentSpinAt = new Map<string, number>();

  constructor(
    private readonly profileRepo: GroupMemberProfileRepository = new GroupMemberProfileRepository(),
    private readonly prismaClient: typeof prisma = prisma,
  ) {}

  async play(context: CommandContext): Promise<string> {
    if (!context.isGroup) {
      return "Game slot hanya bisa dimainkan di grup aktif.";
    }

    const groupJid = context.chatJid;
    const userJid = context.senderUserJid;
    const minBet = SLOT_CONFIG.BET_POINTS;
    const nowMs = Date.now();
    const spinKey = `${groupJid}::${userJid}`;
    const lastSpinAt = this.recentSpinAt.get(spinKey) ?? 0;
    if (nowMs - lastSpinAt < SLOT_COOLDOWN_MS) {
      const waitSec = Math.max(1, Math.ceil((SLOT_COOLDOWN_MS - (nowMs - lastSpinAt)) / 1000));
      return `Mesin slot sedang mendingin! Tunggu *${String(waitSec)} detik* sebelum memutar lagi.`;
    }

    const isSuperOwner = context.role === "SUPER_OWNER" || roleGuard.isSuperOwner(userJid);

    // Initial read
    const profile = await this.profileRepo.findOrCreate(groupJid, userJid);

    // Determine bet amount & all-in flag
    let bet: number = minBet;
    let isAllIn = false;
    const betArg = context.args[0]?.toLowerCase().trim();

    if (betArg === "all" || betArg === "allin") {
      if (!isSuperOwner && profile.pointsBalance < minBet) {
        return [
          "Saldo kamu tidak mencukupi untuk all-in.",
          `Minimal taruhan: ${String(minBet)} Poin.`,
          `Saldo kamu saat ini: ${profile.pointsBalance.toLocaleString("id-ID")} Poin.`,
        ].join("\n");
      }
      bet = isSuperOwner && profile.pointsBalance < minBet ? minBet : profile.pointsBalance;
      isAllIn = true;
    } else if (betArg && betArg.length > 0) {
      const parsedBet = Number(betArg);
      if (!Number.isInteger(parsedBet) || parsedBet < minBet) {
        return `Jumlah taruhan tidak valid. Minimal taruhan adalah ${String(minBet)} poin.`;
      }
      if (parsedBet > MAX_SLOT_BET) {
        return `Maksimal taruhan slot adalah ${MAX_SLOT_BET.toLocaleString("id-ID")} Poin.`;
      }
      if (!isSuperOwner && profile.pointsBalance < parsedBet) {
        return [
          "Poin kamu tidak cukup untuk taruhan ini.",
          `Taruhan diajukan: ${parsedBet.toLocaleString("id-ID")} Poin.`,
          `Saldo kamu: ${profile.pointsBalance.toLocaleString("id-ID")} Poin.`,
          "",
          "Kumpulkan poin dengan menjawab kuis (.kuis, .family100) atau ambil bonus harian (.claim).",
        ].join("\n");
      }
      bet = parsedBet;
      if (profile.pointsBalance > 0 && bet >= Math.floor(profile.pointsBalance * 0.8)) {
        isAllIn = true;
      }
    } else {
      // Default bet
      if (!isSuperOwner && profile.pointsBalance < minBet) {
        return [
          "Poin kamu tidak cukup untuk memutar slot.",
          `Minimal taruhan: ${String(minBet)} Poin.`,
          `Saldo kamu: ${profile.pointsBalance.toLocaleString("id-ID")} Poin.`,
          "",
          "Kumpulkan poin dengan menjawab kuis (.kuis, .family100) atau ambil bonus harian (.claim).",
        ].join("\n");
      }
    }

    if (bet > MAX_SLOT_BET) {
      return `Maksimal taruhan slot adalah ${MAX_SLOT_BET.toLocaleString("id-ID")} Poin.`;
    }

    // --- Educational Weighted RNG (The Reality Trap) ---
    let winRate: number;
    if (isAllIn) {
      winRate = 0.06;
    } else if (bet <= 10 && profile.totalGamesPlayed <= 3) {
      winRate = 0.65;
    } else if (bet <= 10 && profile.totalGamesPlayed <= 10) {
      winRate = 0.35;
    } else {
      winRate = 0.2;
    }

    if (this.recentSpinAt.size >= 1000) {
      const oldestKey = this.recentSpinAt.keys().next().value;
      if (oldestKey) this.recentSpinAt.delete(oldestKey);
    }
    this.recentSpinAt.set(spinKey, nowMs);

    const roll = Math.random();
    const isWin = roll < winRate;

    let reels: [SlotSymbol, SlotSymbol, SlotSymbol];
    let status: SlotPlayResult["status"] = "loss";
    let won = false;
    let rewardPoints = 0;
    let baseRewardMoney = 0n;
    let rewardXp: number = SLOT_CONFIG.LOSS_XP;

    const betTierScale = BigInt(Math.min(4, Math.max(1, Math.floor(bet / 25))));

    if (isWin) {
      won = true;
      const winTier = Math.random();
      if (winTier < 0.06) {
        // Super Jackpot: 7️⃣ 7️⃣ 7️⃣
        reels = ["7️⃣", "7️⃣", "7️⃣"];
        status = "super_jackpot";
        rewardPoints = Math.round(bet * 10);
        baseRewardMoney = SLOT_CONFIG.SUPER_JACKPOT_MONEY * betTierScale;
        rewardXp = SLOT_CONFIG.SUPER_JACKPOT_XP;
      } else if (winTier < 0.28) {
        // Jackpot: 3 identical fruit symbols
        const fruit =
          SLOT_FRUIT_SYMBOLS[Math.floor(Math.random() * SLOT_FRUIT_SYMBOLS.length)] ?? "🍒";
        reels = [fruit, fruit, fruit];
        status = "jackpot";
        rewardPoints = Math.round(bet * 5);
        baseRewardMoney = SLOT_CONFIG.JACKPOT_MONEY * betTierScale;
        rewardXp = SLOT_CONFIG.JACKPOT_XP;
      } else {
        // Match Two
        const pair = SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)] ?? "🍒";
        const others = SLOT_SYMBOLS.filter((s) => s !== pair);
        const single = others[Math.floor(Math.random() * others.length)] ?? "🍋";
        const singlePos = Math.floor(Math.random() * 3);
        const temp: SlotSymbol[] = [pair, pair, pair];
        temp[singlePos] = single;
        reels = [temp[0] ?? pair, temp[1] ?? pair, temp[2] ?? pair];
        status = "match_two";
        rewardPoints = Math.max(1, Math.round(bet * 1.5));
        baseRewardMoney = SLOT_CONFIG.MATCH_TWO_MONEY * betTierScale;
        rewardXp = SLOT_CONFIG.MATCH_TWO_XP;
      }
    } else {
      // Guaranteed distinct losing combination (3 different symbols)
      won = false;
      status = "loss";
      const shuffled = [...SLOT_SYMBOLS].sort(() => Math.random() - 0.5);
      reels = [shuffled[0] ?? "🍒", shuffled[1] ?? "🍇", shuffled[2] ?? "🍉"];
      rewardPoints = 0;
      baseRewardMoney = 0n;
      rewardXp = SLOT_CONFIG.LOSS_XP;
    }

    const currentMoney = toBigIntSafe(profile.moneyBalance);
    const level = Math.max(1, Number.isFinite(profile.level) ? profile.level : 1);
    const rewardMoney =
      baseRewardMoney > 0n
        ? clampMoneyCredit(currentMoney, scaleMoneyByLevel(baseRewardMoney, level))
        : 0n;
    rewardXp = applyGroupXpEvent(groupJid, rewardXp);

    // Net point change:
    const netPoints =
      isSuperOwner && profile.pointsBalance < bet ? rewardPoints : rewardPoints - bet;

    // Run transaction with conditional balance check and audit ledger
    return this.prismaClient.$transaction(async (tx) => {
      const isSuperOwnerSimulation = isSuperOwner && profile.pointsBalance < bet;

      if (!isSuperOwnerSimulation) {
        const updateResult = await tx.groupMemberProfile.updateMany({
          where: {
            id: profile.id,
            pointsBalance: { gte: bet },
          },
          data: {
            pointsBalance: { increment: netPoints },
            experience: { increment: rewardXp },
            totalPointsEarned: rewardPoints > 0 ? { increment: rewardPoints } : undefined,
            moneyBalance: rewardMoney > 0n ? { increment: rewardMoney } : undefined,
            totalMoneyEarned: rewardMoney > 0n ? { increment: rewardMoney } : undefined,
            totalGamesPlayed: { increment: 1 },
            totalGamesWon: won ? { increment: 1 } : undefined,
          },
        });

        if (updateResult.count === 0) {
          return [
            "Poin kamu tidak cukup untuk memutar slot.",
            `Minimal taruhan: ${String(minBet)} Poin.`,
            `Saldo kamu: ${profile.pointsBalance.toLocaleString("id-ID")} Poin.`,
            "",
            "Kumpulkan poin dengan menjawab kuis (.kuis, .family100) atau ambil bonus harian (.claim).",
          ].join("\n");
        }
      } else {
        await tx.groupMemberProfile.update({
          where: { id: profile.id },
          data: {
            pointsBalance: { increment: rewardPoints },
            experience: { increment: rewardXp },
            totalPointsEarned: rewardPoints > 0 ? { increment: rewardPoints } : undefined,
            moneyBalance: rewardMoney > 0n ? { increment: rewardMoney } : undefined,
            totalMoneyEarned: rewardMoney > 0n ? { increment: rewardMoney } : undefined,
            totalGamesPlayed: { increment: 1 },
            totalGamesWon: won ? { increment: 1 } : undefined,
          },
        });
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({
        where: { id: profile.id },
      });

      const correlationId = generateCorrelationId();

      // Ledger row for Points
      await tx.groupMemberTransaction.create({
        data: {
          profileId: profile.id,
          groupJid,
          userJid,
          asset: MemberTransactionAsset.POINT,
          type: MemberTransactionType.GAME_REWARD,
          amount: netPoints,
          balanceBefore: profile.pointsBalance,
          balanceAfter: updated.pointsBalance,
          correlationId,
        },
      });

      // Ledger row for Sultan Money bonus
      if (rewardMoney > 0n) {
        const updatedMoney = toBigIntSafe(updated.moneyBalance);
        await tx.groupMemberTransaction.create({
          data: {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.GAME_REWARD,
            amount: rewardMoney,
            balanceBefore: currentMoney,
            balanceAfter: updatedMoney,
            correlationId,
            note: `slot_${status}`,
          },
        });
      }

      // Ledger row for XP
      if (rewardXp > 0) {
        await tx.groupMemberTransaction.create({
          data: {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.EXPERIENCE,
            type: MemberTransactionType.GAME_REWARD,
            amount: rewardXp,
            balanceBefore: profile.experience,
            balanceAfter: updated.experience,
            correlationId,
          },
        });
      }

      // Check level-up notification
      const oldRank = resolveRank(profile.experience);
      const newRank = resolveRank(updated.experience);
      if (newRank !== oldRank && updated.experience > profile.experience) {
        void levelUpNotifierService.notifyLevelUp({
          groupJid,
          userJid,
          oldRank,
          newRank,
          newXp: updated.experience,
        });
      }

      return this.formatResult({
        reels,
        status,
        betPoints: bet,
        rewardPoints,
        rewardMoney,
        rewardXp,
        balancePoints: updated.pointsBalance,
        won,
        isSuperOwner,
        isAllIn,
      });
    });
  }

  private formatResult(result: SlotPlayResult): string {
    const [r1, r2, r3] = result.reels;
    const reelLine = `     [ ${r1} | ${r2} | ${r3} ]`;

    // Special educational response when losing an ALL-IN
    if (result.isAllIn && !result.won) {
      return [
        "*─── [ 🎰 SLOT - RUNGKAD TOTAL! 🎰 ] ───*",
        reelLine,
        "",
        "💀 *KAMU KALAH DALAM TARUHAN ALL-IN!*",
        `• Taruhan Hangus : -${result.betPoints.toLocaleString("id-ID")} Poin`,
        `• Sisa Poin Kamu : ${result.balancePoints.toLocaleString("id-ID")} Poin`,
        "",
        "⚠️ *PELAJARAN HIDUP:*",
        "Mesin slot & judi online dirancang bandar agar kamu kalah total!",
        "Keserakahan all-in hanya akan membawamu ke jurang kemiskinan.",
        "Kumpulkan poin kembali lewat jalur halal (.kuis, .claim).",
      ].join("\n");
    }

    let title = "";
    if (result.status === "super_jackpot") {
      title = "👑 *SUPER JACKPOT 777!* (10x Lipat)";
    } else if (result.status === "jackpot") {
      title = "🎉 *JACKPOT TIGA KEMBAR!* (5x Lipat)";
    } else if (result.status === "match_two") {
      title = "✨ *MENANG DUA KEMBAR!* (1.5x Lipat)";
    } else {
      title = "❌ *BELUM BERUNTUNG!*";
    }

    const sisaPoin = result.isSuperOwner
      ? "Unlimited (Super Owner)"
      : `${result.balancePoints.toLocaleString("id-ID")} Poin`;

    const lines = [
      "*─── [ MINJI SLOT ] ───*",
      reelLine,
      "",
      title,
      `• Taruhan  : ${result.betPoints.toLocaleString("id-ID")} Poin${result.isSuperOwner ? " (Free)" : ""}`,
      `• Hadiah   : ${result.rewardPoints > 0 ? `+${result.rewardPoints.toLocaleString("id-ID")}` : "0"} Poin`,
      ...(result.rewardMoney > 0n ? [`• Bonus Rp : +${formatRupiah(result.rewardMoney)}`] : []),
      `• XP       : +${String(result.rewardXp)} XP`,
      `• Sisa Poin: ${sisaPoin}`,
    ];

    if (result.isAllIn && result.won) {
      lines.push(
        "",
        "⚠️ *Catatan:* Kamu memenangkan taruhan berisiko tinggi dengan peluang hanya 6%! Jangan jadikan kebiasaan karena dalam jangka panjang, bandar selalu menang.",
      );
    }

    return lines.join("\n");
  }
}

export const slotGameService = new SlotGameService();
