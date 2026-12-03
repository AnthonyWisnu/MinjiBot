import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GlobalRedeemCode,
  type GroupMemberProfile,
} from "@prisma/client";

import { AppUserError } from "../../errors/appUserError";
import { clampMoneyCredit, formatRupiah } from "../../utils/currency";
import { calculateReachableLevel } from "../member/level.service";
import { MAX_SAFE_ECONOMY_INT } from "../member/memberEconomy.service";
import { applyIncomePolicyInTx } from "../rpg/economy/incomePolicy.service";
import {
  parseRpgState,
  serializeRpgState,
  withCrateDelta,
  withItemsDelta,
} from "../rpg/rpgState";
import {
  CRATE_LABELS,
  parseRewardCratesMap,
  parseRewardItemsMap,
  pickMysteryTier,
  VALID_CRATE_TYPES,
  type GlobalRedeemCaps,
} from "./globalRedeem.catalog";
import type {
  CreateGlobalRedeemInput,
  GlobalRedeemRewards,
  GlobalRedeemTx,
  GlobalRedeemTxStore,
} from "./globalRedeem.types";

/** Memvalidasi nominal hadiah & kuota terhadap batas keadilan Top Global atau Non-Global. */
export function validateGlobalRedeemCaps(
  input: CreateGlobalRedeemInput,
  caps: GlobalRedeemCaps,
  isNonGlobal: boolean,
): void {
  const scopeHint = isNonGlobal
    ? ""
    : " (untuk hadiah melebihi batas Top Global, gunakan target:nonglobal)";
  if (input.maxClaims < 1 || input.maxClaims > caps.maxClaims) {
    throw new AppUserError(`Kuota klaim harus antara 1 sampai ${String(caps.maxClaims)}.`);
  }
  if (input.minLevel < 0 || input.minLevel > caps.maxMinLevel) {
    throw new AppUserError(`Syarat minimal level harus 0 sampai ${String(caps.maxMinLevel)}.`);
  }
  if (input.rewards.limit > caps.maxLimit) {
    throw new AppUserError(`Hadiah limit maksimal ${String(caps.maxLimit)} per klaim${scopeHint}.`);
  }
  if (input.rewards.money > caps.maxMoney) {
    throw new AppUserError(`Hadiah uang maksimal ${formatRupiah(caps.maxMoney)} per klaim${scopeHint}.`);
  }
  if (input.rewards.points > caps.maxPoints) {
    throw new AppUserError(
      `Hadiah poin maksimal ${caps.maxPoints.toLocaleString("id-ID")} per klaim${scopeHint}.`,
    );
  }
  if (input.rewards.xp > caps.maxXp) {
    throw new AppUserError(
      `Hadiah XP maksimal ${caps.maxXp.toLocaleString("id-ID")} per klaim${scopeHint}.`,
    );
  }
  for (const crate of VALID_CRATE_TYPES) {
    const qty = input.rewards.crates[crate] ?? 0;
    if (qty > caps.maxCratePerType) {
      throw new AppUserError(
        `Jumlah ${CRATE_LABELS[crate]} maksimal ${String(caps.maxCratePerType)} per klaim${scopeHint}.`,
      );
    }
  }
  for (const [itemId, qty] of Object.entries(input.rewards.items)) {
    if (qty > caps.maxItemPerId) {
      throw new AppUserError(
        `Jumlah item ${itemId} maksimal ${String(caps.maxItemPerId)} per klaim${scopeHint}.`,
      );
    }
  }
}

interface AuditProfileSnapshot {
  id: string;
  groupJid: string;
  userJid: string;
  moneyBalance: bigint;
  limitBalance: number;
  pointsBalance: number;
  experience: number;
}

/** Mencatat entri buku besar mutasi aset (Uang, Limit, Poin, XP) dalam satu transaksi atomik. */
export async function recordGlobalRedeemAuditLogsInTx(input: {
  txRepo: GlobalRedeemTxStore;
  tx: unknown;
  before: AuditProfileSnapshot;
  after: Omit<AuditProfileSnapshot, "id" | "groupJid" | "userJid">;
  granted: GlobalRedeemRewards;
  code: string;
  correlationId: string;
}): Promise<void> {
  const entries: {
    asset: MemberTransactionAsset;
    amount: number | bigint;
    balanceBefore: number | bigint;
    balanceAfter: number | bigint;
    note: string;
  }[] = [
    {
      asset: MemberTransactionAsset.MONEY,
      amount: input.granted.money,
      balanceBefore: input.before.moneyBalance,
      balanceAfter: input.after.moneyBalance,
      note: `sa_redeem:${input.code}`,
    },
    {
      asset: MemberTransactionAsset.LIMIT,
      amount: input.granted.limit,
      balanceBefore: input.before.limitBalance,
      balanceAfter: input.after.limitBalance,
      note: `sa_redeem_limit:${input.code}`,
    },
    {
      asset: MemberTransactionAsset.POINT,
      amount: input.granted.points,
      balanceBefore: input.before.pointsBalance,
      balanceAfter: input.after.pointsBalance,
      note: `sa_redeem_point:${input.code}`,
    },
    {
      asset: MemberTransactionAsset.EXPERIENCE,
      amount: input.granted.xp,
      balanceBefore: input.before.experience,
      balanceAfter: input.after.experience,
      note: `sa_redeem_xp:${input.code}`,
    },
  ];

  for (const entry of entries) {
    const positive =
      typeof entry.amount === "bigint" ? entry.amount > 0n : entry.amount > 0;
    if (!positive) continue;
    await input.txRepo.create(
      {
        profileId: input.before.id,
        groupJid: input.before.groupJid,
        userJid: input.before.userJid,
        asset: entry.asset,
        type: MemberTransactionType.BANSOS_REWARD,
        amount: entry.amount,
        balanceBefore: entry.balanceBefore,
        balanceAfter: entry.balanceAfter,
        correlationId: input.correlationId,
        note: entry.note,
      },
      input.tx,
    );
  }
}

/** Menghitung isi hadiah akhir dan mengkreditkannya ke profil serta ledger member secara atomik. */
export async function applyGlobalRedeemGrantInTx(input: {
  tx: GlobalRedeemTx;
  txRepo: GlobalRedeemTxStore;
  record: GlobalRedeemCode;
  profile: GroupMemberProfile;
  nextClaimedJids: string[];
  recordClaim: () => Promise<GlobalRedeemCode>;
  rollInt: (min: number, max: number) => number;
  correlationId: string;
  now: Date;
}): Promise<{
  settledProfile: GroupMemberProfile;
  granted: GlobalRedeemRewards;
  mysteryTierLabel?: string;
  claimsUsed: number;
}> {
  let mysteryTierLabel: string | undefined;
  let granted: GlobalRedeemRewards;
  if (input.record.isMystery) {
    const tier = pickMysteryTier(input.rollInt);
    mysteryTierLabel = tier.label;
    granted = tier.rewards;
  } else {
    granted = {
      limit: input.record.rewardLimit,
      money: input.record.rewardMoney,
      points: input.record.rewardPoints,
      xp: input.record.rewardXp,
      crates: parseRewardCratesMap(input.record.rewardCrates),
      items: parseRewardItemsMap(input.record.rewardItems),
    };
  }

  if (
    Math.max(input.profile.limitBalance, input.profile.totalLimitsEarned) + granted.limit >
      MAX_SAFE_ECONOMY_INT ||
    Math.max(input.profile.pointsBalance, input.profile.totalPointsEarned) + granted.points >
      MAX_SAFE_ECONOMY_INT ||
    input.profile.experience + granted.xp > MAX_SAFE_ECONOMY_INT
  ) {
    throw new AppUserError("Hadiah kode akan melebihi batas maksimum saldo.");
  }

  const moneyCredit = clampMoneyCredit(input.profile.moneyBalance, granted.money);
  const updatedCode = await input.recordClaim();

  let nextState = parseRpgState(input.profile.rpgState);
  for (const crate of VALID_CRATE_TYPES) {
    const qty = granted.crates[crate] ?? 0;
    if (qty > 0) nextState = withCrateDelta(nextState, crate, qty);
  }
  if (Object.keys(granted.items).length > 0) {
    nextState = withItemsDelta(nextState, granted.items);
  }

  const nextXp = input.profile.experience + granted.xp;
  const nextLevel = Math.max(input.profile.level, calculateReachableLevel(nextXp));
  const updatedProfile = await input.tx.groupMemberProfile.update({
    where: { id: input.profile.id },
    data: {
      ...(granted.limit > 0
        ? {
            limitBalance: { increment: granted.limit },
            totalLimitsEarned: { increment: granted.limit },
          }
        : {}),
      ...(moneyCredit > 0n
        ? {
            moneyBalance: { increment: moneyCredit },
            totalMoneyEarned: { increment: moneyCredit },
          }
        : {}),
      ...(granted.points > 0
        ? {
            pointsBalance: { increment: granted.points },
            totalPointsEarned: { increment: granted.points },
          }
        : {}),
      ...(granted.xp > 0 ? { experience: { increment: granted.xp }, level: nextLevel } : {}),
      rpgState: serializeRpgState(nextState),
    },
  });

  const finalGranted = { ...granted, money: moneyCredit };
  await recordGlobalRedeemAuditLogsInTx({
    txRepo: input.txRepo,
    tx: input.tx,
    before: input.profile,
    after: updatedProfile,
    granted: finalGranted,
    code: input.record.code,
    correlationId: input.correlationId,
  });

  const settledProfile =
    moneyCredit > 0n
      ? await applyIncomePolicyInTx({
          tx: input.tx,
          profile: updatedProfile,
          grossIncome: moneyCredit,
          correlationId: input.correlationId,
          txRepo: input.txRepo,
          now: input.now,
        })
      : updatedProfile;

  return {
    settledProfile,
    granted: finalGranted,
    mysteryTierLabel,
    claimsUsed: updatedCode.claimedCount,
  };
}
