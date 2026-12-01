import { MemberTransactionAsset, MemberTransactionType } from "@prisma/client";
import { AppUserError } from "../../../errors/appUserError";
import { formatRupiah } from "../../../utils/currency";
import { generateCorrelationId } from "../../member/memberEconomy.service";
import { lockMemberProfilesInTx } from "../economy/concurrencyLock.helper";
import { TOOL_SPECS } from "../rpgCatalog";
import { parseRpgState, serializeRpgState, TOOL_TYPES, withItemsDelta, withToolState, type ToolType } from "../rpgState";
import type { ToolRepairEntry, ToolRepairResult } from "./combatAndGear.types";
import { calculateToolRepairQuote } from "./combatRules";
import { ToolEnchant } from "./toolEnchant";

export abstract class ToolRepair extends ToolEnchant {
  async repairTools(
    groupJid: string,
    userJid: string,
    target: ToolType | "all" = "all",
  ): Promise<ToolRepairResult> {
    const correlationId = generateCorrelationId();
    const targetTools: readonly ToolType[] = target === "all" ? TOOL_TYPES : [target];

    return this.db.$transaction(async (tx) => {
      await lockMemberProfilesInTx(tx, groupJid, userJid);
      const profile = await this.profileRepo.findOrCreate(groupJid, userJid, tx);
      const state = parseRpgState(profile.rpgState);

      const entries: ToolRepairEntry[] = [];
      let totalMoneyCost = 0n;
      const totalMaterials: Record<string, number> = {};
      let nextState = state;

      for (const toolId of targetTools) {
        const cur = state.tools[toolId];
        if (cur.level <= 0 || cur.durability >= 100) {
          continue;
        }
        const quote = calculateToolRepairQuote(toolId, cur.level, cur.durability, state);
        totalMoneyCost += quote.moneyCost;
        for (const [mat, qty] of Object.entries(quote.materials)) {
          totalMaterials[mat] = (totalMaterials[mat] ?? 0) + qty;
        }
        nextState = withToolState(nextState, toolId, { level: cur.level, durability: 100 });
        entries.push({
          toolId,
          toolLabel: TOOL_SPECS[toolId].label,
          level: cur.level,
          durabilityBefore: cur.durability,
          durabilityAfter: 100,
          moneyCost: quote.moneyCost,
          materialsUsed: quote.materials,
        });
      }

      if (entries.length === 0) {
        const ownedAny = targetTools.some((t) => state.tools[t].level > 0);
        throw new AppUserError(
          ownedAny
            ? "Semua alat yang dipilih masih dalam kondisi prima (Durability 100%)."
            : target === "all"
              ? "Kamu belum memiliki alat apapun. Buat dulu dengan *.craft <alat>*!"
              : `Kamu belum memiliki ${TOOL_SPECS[target].label}. Buat dulu dengan *.craft ${target}*!`,
        );
      }

      if (profile.moneyBalance < totalMoneyCost) {
        throw new AppUserError(
          `Biaya perbaikan adalah ${formatRupiah(totalMoneyCost)}, dompetmu: ${formatRupiah(profile.moneyBalance)}.`,
        );
      }

      const missing: string[] = [];
      const matDeltas: Record<string, number> = {};
      for (const [mat, reqQty] of Object.entries(totalMaterials)) {
        const owned = state.items[mat] ?? 0;
        if (owned < reqQty) {
          missing.push(`${mat} (${String(owned)}/${String(reqQty)})`);
        }
        matDeltas[mat] = -reqQty;
      }
      if (missing.length > 0) {
        throw new AppUserError(`Bahan kurang untuk perbaikan alat: ${missing.join(", ")}.`);
      }

      nextState = withItemsDelta(nextState, matDeltas);

      const debitRes = await tx.groupMemberProfile.updateMany({
        where: { id: profile.id, moneyBalance: { gte: totalMoneyCost } },
        data: {
          moneyBalance: { decrement: totalMoneyCost },
          rpgState: serializeRpgState(nextState),
        },
      });
      if (debitRes.count === 0) {
        throw new AppUserError("Saldo dompet tidak cukup saat memperbaiki alat.");
      }

      const updated = await tx.groupMemberProfile.findUniqueOrThrow({ where: { id: profile.id } });
      if (totalMoneyCost > 0n) {
        await this.txRepo.create(
          {
            profileId: profile.id,
            groupJid,
            userJid,
            asset: MemberTransactionAsset.MONEY,
            type: MemberTransactionType.RPG_LOSS,
            amount: -totalMoneyCost,
            balanceBefore: profile.moneyBalance,
            balanceAfter: updated.moneyBalance,
            correlationId,
            note: `repair_${target}`,
          },
          tx,
        );
      }

      return {
        repaired: entries,
        totalMoneyCost,
        totalMaterialsUsed: totalMaterials,
        currentMoney: updated.moneyBalance,
      };
    });
  }
}
