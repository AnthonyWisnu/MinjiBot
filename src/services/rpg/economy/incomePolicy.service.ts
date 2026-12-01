import {
  MemberTransactionAsset,
  MemberTransactionType,
  type GroupMemberProfile,
} from "@prisma/client";

import { toWibDateKey } from "../../../utils/wibDate";
import { parseRpgState, serializeRpgState } from "../rpgState";
import { applyDebtCollectorSeizure } from "./pinjol.service";
import { applyDailyAutoWealthTaxInTx } from "./wealthTax.service";
import { settlePendingWealthTaxFromInflowInTx } from "./wealthTax.settlement";
import type { AutoWealthTaxTx, AutoWealthTaxTxRepo } from "./wealthTax.types";

interface IncomePolicyInput {
  tx: object;
  profile: GroupMemberProfile;
  grossIncome: bigint;
  correlationId: string;
  txRepo?: AutoWealthTaxTxRepo;
  now: Date;
  debtAlreadySettled?: boolean;
  pendingTaxAlreadySettled?: boolean;
}

export interface IncomePolicyOutcome {
  profile: GroupMemberProfile;
  autoWealthTaxPaid: bigint;
  pendingTaxSettled: bigint;
  debtSeized: bigint;
}

export async function applyIncomePolicyDetailedInTx({
  tx,
  profile,
  grossIncome,
  correlationId,
  txRepo,
  now,
  debtAlreadySettled,
  pendingTaxAlreadySettled,
}: IncomePolicyInput): Promise<IncomePolicyOutcome> {
  const database = tx as AutoWealthTaxTx;
  let state = parseRpgState(profile.rpgState);
  let wallet = profile.moneyBalance;
  let debtSeized = 0n;
  let pendingTaxSettled = 0n;
  let remainingInflow = grossIncome > 0n ? grossIncome : 0n;

  if (!debtAlreadySettled && remainingInflow > 0n) {
    const settled = applyDebtCollectorSeizure(
      state,
      remainingInflow < wallet ? remainingInflow : wallet,
      now.getTime(),
    );
    if (settled.debtSeized > 0n) {
      if (!database.groupMemberProfile?.updateMany) {
        throw new Error("Penyimpanan pelunasan pinjol tidak tersedia");
      }
      const result = await database.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: settled.debtSeized } },
        data: {
          moneyBalance: { decrement: settled.debtSeized },
          rpgState: serializeRpgState(settled.nextState),
        },
      });
      if (result.count !== 1) throw new Error("Saldo berubah saat pelunasan pinjol");
      const debit = {
        profileId: profile.id,
        groupJid: profile.groupJid,
        userJid: profile.userJid,
        asset: MemberTransactionAsset.MONEY,
        type: MemberTransactionType.RPG_LOSS,
        amount: -settled.debtSeized,
        balanceBefore: wallet,
        balanceAfter: wallet - settled.debtSeized,
        correlationId,
        note: "pinjol_pelunasan_otomatis",
      };
      if (txRepo) await txRepo.create(debit, tx);
      else await database.groupMemberTransaction?.createMany({ data: [debit] });
      wallet -= settled.debtSeized;
      remainingInflow = remainingInflow > settled.debtSeized ? remainingInflow - settled.debtSeized : 0n;
      debtSeized = settled.debtSeized;
      state = settled.nextState;
    }
  }

  const tax = await applyDailyAutoWealthTaxInTx({
    tx: database,
    profileId: profile.id,
    groupJid: profile.groupJid,
    userJid: profile.userJid,
    currentWallet: wallet,
    currentBank: profile.bankBalance,
    state,
    todayKey: toWibDateKey(now),
    correlationId,
    txRepo,
    now,
  });
  wallet = tax.walletAfter;
  state = tax.nextState;

  if (!pendingTaxAlreadySettled && remainingInflow > 0n && wallet > 0n) {
    const seizeBasis = remainingInflow < wallet ? remainingInflow : wallet;
    const taxSettle = await settlePendingWealthTaxFromInflowInTx({
      tx: database,
      profileId: profile.id,
      groupJid: profile.groupJid,
      userJid: profile.userJid,
      grossInflow: seizeBasis,
      walletBefore: wallet,
      walletDebited: true,
      state,
      correlationId,
      txRepo,
    });
    if (taxSettle.settledTax > 0n) {
      if (!database.groupMemberProfile?.updateMany) {
        throw new Error("Penyimpanan pelunasan tunggakan pajak tidak tersedia");
      }
      const resTax = await database.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: taxSettle.settledTax } },
        data: {
          moneyBalance: { decrement: taxSettle.settledTax },
          rpgState: serializeRpgState(taxSettle.nextState),
        },
      });
      if (resTax.count !== 1) throw new Error("Saldo berubah saat pelunasan tunggakan pajak");
      wallet -= taxSettle.settledTax;
      pendingTaxSettled = taxSettle.settledTax;
      state = taxSettle.nextState;
    }
  }

  return {
    profile: {
      ...profile,
      moneyBalance: wallet,
      bankBalance: tax.bankAfter,
      rpgState: serializeRpgState(state),
    },
    autoWealthTaxPaid: tax.taxPaid + pendingTaxSettled,
    pendingTaxSettled,
    debtSeized,
  };
}

export async function applyIncomePolicyInTx(
  input: IncomePolicyInput,
): Promise<GroupMemberProfile> {
  const outcome = await applyIncomePolicyDetailedInTx(input);
  return outcome.profile;
}
